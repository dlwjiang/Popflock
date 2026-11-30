import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ApiError,
  createCache,
  createPost,
  getCacheView,
  getUserProfile,
  joinCache,
  listUserCaches,
  toggleVote,
  updateHostSettings,
  updateSlot,
  upsertUserProfile,
} from "@/lib/store";
import { sanitizeNextPath, toAuthUserSummary } from "@/lib/supabase-server";

describe("OAuth redirect & user summary helpers", () => {
  it("allows safe relative redirect paths and blocks open redirects", () => {
    expect(sanitizeNextPath("/")).toBe("/");
    expect(sanitizeNextPath("/amber-otter")).toBe("/amber-otter");
    expect(sanitizeNextPath("/amber-otter?tab=recent")).toBe("/amber-otter?tab=recent");

    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath("")).toBe("/");
    expect(sanitizeNextPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeNextPath("//evil.example/phish")).toBe("/");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeNextPath("/amber-otter\r\nSet-Cookie: bad=1")).toBe("/");
    expect(sanitizeNextPath("/%09/example.com")).toBe("/");
    expect(sanitizeNextPath("/\t/example.com")).toBe("/");
  });

  it("extracts display name, avatar, and provider across Google, GitHub, and Apple", () => {
    const googleUser = {
      id: "u-google",
      email: "ada@gmail.com",
      app_metadata: { provider: "google" },
      user_metadata: { full_name: "Ada Lovelace", picture: "https://lh3.example/ada.png" },
    } as unknown as User;
    expect(toAuthUserSummary(googleUser)).toEqual({
      id: "u-google",
      email: "ada@gmail.com",
      displayName: "Ada Lovelace",
      avatarUrl: "https://lh3.example/ada.png",
      provider: "google",
    });

    const githubUser = {
      id: "u-gh",
      email: "octo@github.com",
      app_metadata: { provider: "github" },
      user_metadata: { user_name: "octocat", avatar_url: "https://avatars.example/octo.png" },
    } as unknown as User;
    expect(toAuthUserSummary(githubUser)).toEqual({
      id: "u-gh",
      email: "octo@github.com",
      displayName: "octocat",
      avatarUrl: "https://avatars.example/octo.png",
      provider: "github",
    });

    const appleSubsequentUser = {
      id: "u-apple",
      email: "grace@privaterelay.appleid.com",
      app_metadata: { provider: "apple" },
      user_metadata: {},
    } as unknown as User;
    expect(toAuthUserSummary(appleSubsequentUser)).toEqual({
      id: "u-apple",
      email: "grace@privaterelay.appleid.com",
      displayName: "grace",
      avatarUrl: null,
      provider: "apple",
    });
  });
});

describe("Cross-device signed-in user identity in store", () => {
  let storePath: string;
  const origSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origLocalPath = process.env.GEOCACHE_LOCAL_STORE_PATH;

  beforeEach(() => {
    storePath = path.join(os.tmpdir(), `popflock-auth-test-${randomUUID()}.json`);
    process.env.GEOCACHE_LOCAL_STORE_PATH = storePath;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  afterEach(async () => {
    if (origSupabaseUrl !== undefined) {
      process.env.NEXT_PUBLIC_SUPABASE_URL = origSupabaseUrl;
    } else {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    }
    if (origServiceKey !== undefined) {
      process.env.SUPABASE_SERVICE_ROLE_KEY = origServiceKey;
    } else {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
    if (origLocalPath !== undefined) {
      process.env.GEOCACHE_LOCAL_STORE_PATH = origLocalPath;
    } else {
      delete process.env.GEOCACHE_LOCAL_STORE_PATH;
    }
    await fs.rm(storePath, { force: true });
  });

  it("preserves host controls and PIN bypass across devices via ownerUserId", async () => {
    const hostUserId = "user-host-1";
    const created = await createCache({
      slug: "amber-otter",
      prompt: "Launch planning",
      pin: "4242",
      displayName: "Host Alice",
      ownerUserId: hostUserId,
    });

    // Unauthenticated guest on another device hits PIN gate
    const guestRes = await getCacheView(created.slug, {});
    expect(guestRes.status).toBe("pin_required");

    // Signed-in host on another device (no local hostToken or PIN) bypasses PIN and is recognized as host
    const crossDeviceView = await getCacheView(created.slug, { userId: hostUserId });
    expect(crossDeviceView.status).toBe("ok");
    if (crossDeviceView.status === "ok") {
      expect(crossDeviceView.view.isHost).toBe(true);
      expect(crossDeviceView.view.mySlotId).toBe(created.view.mySlotId);
    }

    // Signed-in host can change room settings without local hostToken
    const updated = await updateHostSettings(
      created.slug,
      { userId: hostUserId },
      { prompt: "Updated from laptop", isFrozen: true }
    );
    expect(updated.prompt).toBe("Updated from laptop");
    expect(updated.isFrozen).toBe(true);

    // Different signed-in user is NOT host
    await expect(
      updateHostSettings(created.slug, { userId: "user-other-2" }, { isFrozen: false })
    ).rejects.toMatchObject({ status: 403, code: "HOST_REQUIRED" });
  });

  it("unifies author posts, edits, votes, and active pop-up history across devices", async () => {
    const hostUserId = "user-host-2";
    const memberUserId = "user-member-2";

    const room = await createCache({
      slug: "coral-finch",
      prompt: "Team ideas",
      displayName: "Host",
      ownerUserId: hostUserId,
    });
    const hostPost = await createPost(
      room.slug,
      { authorToken: room.authorToken, userId: hostUserId },
      { content: "Idea from host" }
    );

    // Member joins & posts on Device A while signed in
    const firstPost = await createPost(
      room.slug,
      { userId: memberUserId },
      { displayName: "Mina", content: "First thought on phone" }
    );

    // Member opens the room on Device B (only cookie userId, no local authorToken)
    const rejoined = await joinCache(room.slug, { userId: memberUserId }, { displayName: "ShouldNotDuplicate" });
    expect(rejoined.slotId).toBe(firstPost.slotId);
    expect(rejoined.view.participantCount).toBe(2);

    // Member publishes a second post from Device B -> stays under the exact same author identity
    const secondPost = await createPost(
      room.slug,
      { userId: memberUserId },
      { content: "Follow-up on desktop" }
    );
    expect(secondPost.slotId).toBe(firstPost.slotId);
    expect(secondPost.view.participantCount).toBe(2);

    // Member edits their first post from Device B
    const edited = await updateSlot(
      room.slug,
      { userId: memberUserId },
      { postId: firstPost.postId, content: "Refined thought on desktop" }
    );
    const editedSlot = edited.view.slots.find((s) => s.id === firstPost.postId);
    expect(editedSlot?.content).toBe("Refined thought on desktop");
    expect(editedSlot?.isMine).toBe(true);

    // Member votes on host's post from Device B
    const voted = await toggleVote(room.slug, { userId: memberUserId }, hostPost.postId);
    const target = voted.slots.find((s) => s.id === hostPost.postId);
    expect(target?.voteCount).toBe(1);
    expect(target?.votedByMe).toBe(true);

    // Bogus explicit X-Author-Token is still rejected even when userId is present
    await expect(
      createPost(
        room.slug,
        { authorToken: "bogus-token", userId: memberUserId },
        { content: "Should fail" }
      )
    ).rejects.toBeInstanceOf(ApiError);

    // Both host and member see the room in listUserCaches with accurate isHost flags
    const hostRooms = await listUserCaches(hostUserId);
    expect(hostRooms).toHaveLength(1);
    expect(hostRooms[0].slug).toBe("coral-finch");
    expect(hostRooms[0].isHost).toBe(true);

    const memberRooms = await listUserCaches(memberUserId);
    expect(memberRooms).toHaveLength(1);
    expect(memberRooms[0].slug).toBe("coral-finch");
    expect(memberRooms[0].isHost).toBe(false);
  });

  it("saves and reads persistent user profile displayName and avatarId", async () => {
    const userId = "user-profile-1";
    expect(await getUserProfile(userId)).toBeNull();

    const saved = await upsertUserProfile(userId, {
      displayName: "  Ada  Lovelace  ",
      avatarId: "otter",
    });
    expect(saved?.displayName).toBe("Ada Lovelace");
    expect(saved?.avatarId).toBe("otter");

    const loaded = await getUserProfile(userId);
    expect(loaded?.displayName).toBe("Ada Lovelace");
    expect(loaded?.avatarId).toBe("otter");

    const sanitized = await upsertUserProfile(userId, { avatarId: "not-a-real-avatar" });
    expect(sanitized?.avatarId).toBeNull();
  });
});
