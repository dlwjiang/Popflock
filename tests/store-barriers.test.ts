import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimCacheHost,
  createCache,
  createPost,
  deleteCache,
  getCacheView,
  joinCache,
  toggleVote,
  updateHostSettings,
  updateSlot,
  updateUserBilling,
  type AuthContext,
  type UpdateSlotInput,
} from "@/lib/store";

const slug = "amber-otter";
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "geocache-store-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

async function readView(auth: AuthContext = {}, location = slug) {
  const result = await getCacheView(location, auth);
  if (result.status !== "ok") {
    throw new Error(`Expected an accessible cache, got ${result.status}`);
  }
  return result.view;
}

describe("cache creation and author barriers", () => {
  it("creates a normalized location with distinct host and author credentials", async () => {
    const cache = await createCache({
      slug: " Amber Otter ",
      prompt: " Choose a route. ",
      ttlHours: 2,
      displayName: " Maya  Stone ",
    });

    expect(cache.slug).toBe(slug);
    expect(cache.hostToken).toBeTruthy();
    expect(cache.authorToken).toBeTruthy();
    expect(cache.hostToken).not.toBe(cache.authorToken);
    expect(cache.view).toMatchObject({ slug, prompt: "Choose a route.", storageMode: "local" });
    expect(Date.parse(cache.view.expiresAt) - Date.parse(cache.view.createdAt)).toBe(7_200_000);
    expect(cache.view.slots).toHaveLength(1);
    expect(cache.view.slots[0]).toMatchObject({
      id: cache.view.mySlotId,
      displayName: "Maya Stone",
      content: "",
      isHost: true,
      isMine: true,
    });
    expect(await readView({}, "Amber Otter")).toMatchObject({ isHost: false, mySlotId: null });
    await expect(createCache({ slug })).rejects.toMatchObject({ status: 409, code: "SLUG_TAKEN" });
  });

  it("scopes updates to the token's own slot and preserves the assigned color", async () => {
    const host = await createCache({ slug, displayName: "Host" });
    const hostSlot = host.view.slots[0];
    await updateSlot(slug, { authorToken: host.authorToken }, { content: "Host draft" });
    const guest = await joinCache(slug, {}, { displayName: "Guest" });
    const guestSlot = guest.view.slots.find(({ id }) => id === guest.slotId);
    expect(guestSlot?.colorId).not.toBe(hostSlot.colorId);

    const attemptedOverride: UpdateSlotInput & { slotId: string; colorId: string } = {
      slotId: hostSlot.id,
      colorId: hostSlot.colorId,
      displayName: "Host",
      content: "Guest draft",
    };
    const updated = await updateSlot(slug, { authorToken: guest.authorToken }, attemptedOverride);
    expect(updated).toMatchObject({ slotId: guest.slotId, created: false });
    await expect(updateSlot(slug, { authorToken: "invalid-token" }, { content: "Overwrite" }))
      .rejects.toMatchObject({ status: 403, code: "INVALID_AUTHOR_TOKEN" });

    const view = await readView({ authorToken: guest.authorToken });
    expect(view.slots).toHaveLength(2);
    expect(view.slots.find(({ id }) => id === hostSlot.id)).toMatchObject({
      content: "Host draft", colorId: hostSlot.colorId, isMine: false,
    });
    expect(view.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      content: "Guest draft", displayName: "Host", colorId: guestSlot?.colorId, isMine: true,
    });
  });

  it("reclaims the same slot and token on repeated joins", async () => {
    await createCache({ slug });
    const guest = await joinCache(slug, {}, { displayName: "Scout" });
    const auth = { authorToken: guest.authorToken };
    await updateSlot(slug, auth, { content: "Saved route" });

    for (let i = 0; i < 2; i++) {
      const reclaimed = await joinCache(slug, auth, { displayName: "Replacement", isAgent: true });
      expect(reclaimed).toMatchObject({ slotId: guest.slotId, authorToken: guest.authorToken });
      expect(reclaimed.view.slots).toHaveLength(2);
      expect(reclaimed.view.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
        displayName: "Scout", content: "Saved route", isAgent: false, isMine: true,
      });
    }
  });

  it("gates reads, joins and first writes with a PIN and recognizes returning authors", async () => {
    await createCache({ slug, pin: "7249" });
    for (const auth of [{}, { pin: "9999" }]) {
      expect(await getCacheView(slug, auth)).toEqual({ status: "pin_required", slug, hasPin: true });
      await expect(joinCache(slug, auth, {})).rejects.toMatchObject({
        status: 401, code: "PIN_REQUIRED",
      });
      await expect(updateSlot(slug, auth, { content: "Blocked" })).rejects.toMatchObject({
        status: 401, code: "PIN_REQUIRED",
      });
    }

    expect((await readView({ pin: "7249" })).slots).toHaveLength(1);
    const guest = await joinCache(slug, { pin: "7249" }, { displayName: "Scout" });
    const auth = { authorToken: guest.authorToken };
    expect(await readView(auth)).toMatchObject({ hasPin: true, mySlotId: guest.slotId });
    expect(await updateSlot(slug, auth, { content: "PIN-gated draft" }))
      .toMatchObject({ slotId: guest.slotId, created: false });
  });
});

describe("publishing posts and replies", () => {
  it("publishes the first post in place and keeps the author's identity across posts and replies", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const host = await createCache({ slug, displayName: "Host", isAgent: true });
    const { mySlotId, me } = host.view;
    const auth = { authorToken: host.authorToken };
    vi.setSystemTime(new Date("2026-01-01T00:01:00Z"));

    const first = await createPost(slug, auth, { content: "First\r\npost" });
    expect(first).toMatchObject({ slotId: mySlotId, postId: mySlotId, created: false });
    expect(first.view.slots[0]).toMatchObject({
      content: "First\npost", originalContent: "First\npost", editedAt: null, parentId: null,
      isPublished: true, createdAt: new Date().toISOString(),
    });

    const second = await createPost(slug, auth, { content: "Second post", displayName: " New  name " });
    expect(second).toMatchObject({ slotId: mySlotId, created: true });
    expect(second.postId).not.toBe(mySlotId);
    const reply = await createPost(slug, auth, { content: "Reply", parentId: second.postId });
    const view = await readView(auth);
    expect(view).toMatchObject({
      participantCount: 1,
      mySlotId,
      me: { ...me, displayName: "New name" },
    });
    expect(view.slots).toHaveLength(3);
    for (const slot of view.slots) {
      expect(slot).toMatchObject({
        displayName: "New name", colorId: me?.colorId, isMine: true, isHost: true, isAgent: true,
      });
    }
    expect(view.slots.find(({ id }) => id === reply.postId)?.parentId).toBe(second.postId);

    const renamed = await updateSlot(slug, auth, { postId: reply.postId, displayName: "Scout" });
    expect(renamed.view.me?.displayName).toBe("Scout");
    expect(renamed.view.slots.map(({ displayName, colorId }) => ({ displayName, colorId })))
      .toEqual(Array(3).fill({ displayName: "Scout", colorId: me?.colorId }));
  });

  it("keeps a post's baseline through edits, clearing and restoring the original", async () => {
    const host = await createCache({ slug });
    const auth = { authorToken: host.authorToken };
    const root = await createPost(slug, auth, { content: "Root" });
    const post = await createPost(slug, auth, { content: "Original" });

    for (const content of ["Changed", "", "Original"]) {
      const updated = await updateSlot(slug, auth, { postId: post.postId, content });
      expect(updated.view.slots.find(({ id }) => id === post.postId)).toMatchObject({
        content,
        originalContent: "Original",
        isPublished: true,
        editedAt: content === "Original" ? null : expect.any(String),
      });
      expect(updated.view.slots.find(({ id }) => id === root.postId)?.content).toBe("Root");
    }

    const outsider = await createPost(slug, {}, { content: "Another author" });
    await expect(updateSlot(slug, { authorToken: outsider.authorToken }, {
      postId: post.postId, displayName: "Impostor", content: "Overwrite",
    })).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_POST" });
    await expect(updateSlot(slug, {}, { postId: post.postId, content: "Overwrite" }))
      .rejects.toMatchObject({ status: 403, code: "FORBIDDEN_POST" });
  });

  it("loads legacy posts and captures their original text on the first edit", async () => {
    const host = await createCache({ slug });
    const file = join(directory, "store.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    const row = data.slots[slug][0];
    row.content = "Legacy text";
    delete row.originalContent;
    delete row.parentId;
    delete row.editedAt;
    await writeFile(file, JSON.stringify(data));

    expect((await readView()).slots[0]).toMatchObject({
      originalContent: null, parentId: null, editedAt: null, isPublished: true,
    });
    const edited = await updateSlot(slug, { authorToken: host.authorToken }, { content: "New text" });
    expect(edited.view.slots[0]).toMatchObject({
      originalContent: "Legacy text", editedAt: expect.any(String), content: "New text",
    });
  });

  it("rejects replies to missing, unpublished and hidden posts", async () => {
    const host = await createCache({ slug });
    const auth = { authorToken: host.authorToken };
    const missing = { status: 404, code: "PARENT_NOT_FOUND" };
    for (const parentId of ["missing", host.view.mySlotId]) {
      await expect(createPost(slug, auth, { content: "Reply", parentId })).rejects.toMatchObject(missing);
    }
    const post = await createPost(slug, auth, { content: "Published" });
    await updateHostSettings(slug, { hostToken: host.hostToken }, { hideSlotId: post.postId });
    await expect(createPost(slug, auth, { content: "Reply", parentId: post.postId }))
      .rejects.toMatchObject(missing);
    await updateHostSettings(slug, { hostToken: host.hostToken }, { unhideSlotId: post.postId });
    const reply = await createPost(slug, {}, { content: "Reply", parentId: post.postId });
    expect(reply.view.slots.find(({ id }) => id === reply.postId)).toMatchObject({
      parentId: post.postId, originalContent: "Reply", isPublished: true,
    });
  });

  it("keeps both posts and the earliest vote anchor on concurrent first publishes", async () => {
    const host = await createCache({ slug });
    const auth = { authorToken: host.authorToken };
    const posts = await Promise.all([
      createPost(slug, auth, { content: "First" }),
      createPost(slug, auth, { content: "Second" }),
    ]);
    expect(new Set(posts.map(({ postId }) => postId)).size).toBe(2);
    expect(posts.map(({ created }) => created).sort()).toEqual([false, true]);
    const persisted = await readView(auth);
    expect(persisted.mySlotId).toBe(host.view.mySlotId);
    expect(persisted.slots.map(({ originalContent }) => originalContent).sort()).toEqual(["First", "Second"]);
  });

  it("preserves concurrent agent appends and their original baseline", async () => {
    const host = await createCache({ slug });
    const auth = { authorToken: host.authorToken };
    const post = await createPost(slug, auth, { content: "Original" });

    await Promise.all(["First append", "Second append", "Third append"].map((content) =>
      updateSlot(slug, auth, { postId: post.postId, content, append: true })
    ));
    const [saved] = (await readView(auth)).slots;
    const [originalLine, ...appended] = saved.content.split("\n");
    expect(originalLine).toBe("Original");
    expect(appended.sort()).toEqual(["First append", "Second append", "Third append"]);
    expect(saved).toMatchObject({ originalContent: "Original", editedAt: expect.any(String) });
  });
});

describe("independent likes and polls", () => {
  it("supports unlimited 1-per-post likes and toggles cleanly with no vote cap", async () => {
    const host = await createCache({ slug });
    const first = await createPost(slug, {}, { content: "First post" });
    const second = await createPost(slug, {}, { content: "Second post" });
    const auth = { authorToken: host.authorToken };

    const votedFirst = await toggleVote(slug, auth, first.slotId);
    expect(votedFirst.myVotesUsed).toBe(1);
    const votedSecond = await toggleVote(slug, auth, second.slotId);
    expect(votedSecond.myVotesUsed).toBe(2);

    const otherVote = await toggleVote(slug, { authorToken: second.authorToken }, first.slotId);
    expect(otherVote.slots.find(({ id }) => id === first.slotId)?.voteCount).toBe(2);

    const removed = await toggleVote(slug, auth, first.slotId);
    expect(removed.myVotesUsed).toBe(1);
    expect(removed.slots.find(({ id }) => id === first.slotId)).toMatchObject({
      voteCount: 1, votedByMe: false,
    });
    expect(removed.slots.find(({ id }) => id === second.slotId)).toMatchObject({
      voteCount: 1, votedByMe: true,
    });
  });

  it("pauses poll creation and poll voting independently while post likes remain enabled", async () => {
    const host = await createCache({ slug });
    const auth = { authorToken: host.authorToken };
    const hostAuth = { hostToken: host.hostToken };
    const poll = await createPost(slug, auth, {
      content: "Best trail?",
      pollOptions: ["North Ridge", "Pine Loop"],
    });
    const option = poll.view.slots.find((s) => s.parentId === poll.postId)!;

    await updateHostSettings(slug, hostAuth, { votingEnabled: false });

    await expect(
      createPost(slug, auth, { content: "New poll?", pollOptions: ["A", "B"] })
    ).rejects.toMatchObject({ status: 403, code: "POLLS_DISABLED" });

    await expect(toggleVote(slug, auth, option.id)).rejects.toMatchObject({
      status: 403, code: "VOTING_DISABLED",
    });

    // Regular post likes still work when polls are paused
    const liked = await toggleVote(slug, auth, poll.postId);
    expect(liked.slots.find(({ id }) => id === poll.postId)).toMatchObject({
      voteCount: 1, votedByMe: true,
    });
  });
});

describe("host controls and store lifecycle", () => {
  it("requires host credentials and blocks writes, joins and votes while frozen", async () => {
    const host = await createCache({ slug });
    const guest = await joinCache(slug, {}, {});
    const auth = { authorToken: guest.authorToken };
    const hostAuth = { hostToken: host.hostToken };

    await expect(updateHostSettings(slug, auth, { isFrozen: true })).rejects.toMatchObject({
      status: 403, code: "HOST_REQUIRED",
    });
    await updateHostSettings(slug, hostAuth, { isFrozen: true });
    expect((await readView()).isFrozen).toBe(true);
    const frozen = { status: 423, code: "CACHE_FROZEN" };
    await expect(updateSlot(slug, auth, { content: "Blocked" })).rejects.toMatchObject(frozen);
    await expect(joinCache(slug, {}, {})).rejects.toMatchObject(frozen);
    await expect(toggleVote(slug, auth, host.view.slots[0].id)).rejects.toMatchObject(frozen);

    await updateHostSettings(slug, hostAuth, { isFrozen: false });
    await updateSlot(slug, auth, { content: "Allowed" });
    const view = await readView();
    expect(view.isFrozen).toBe(false);
    expect(view.slots.find(({ id }) => id === guest.slotId)?.content).toBe("Allowed");
  });

  it("hides a slot from public reads and restores its content on unhide", async () => {
    const host = await createCache({ slug });
    const guest = await joinCache(slug, {}, {});
    const hostAuth = { hostToken: host.hostToken };
    await updateSlot(slug, { authorToken: guest.authorToken }, { content: "Guest note" });

    await updateHostSettings(slug, hostAuth, { hideSlotId: guest.slotId });
    const publicView = await readView();
    expect(publicView.hiddenCount).toBe(1);
    expect(publicView.slots.map(({ id }) => id)).toEqual([host.view.slots[0].id]);
    const hostView = await readView(hostAuth);
    expect(hostView.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      isHidden: true, content: "Guest note",
    });

    await updateHostSettings(slug, hostAuth, { unhideSlotId: guest.slotId });
    const restored = await readView();
    expect(restored.hiddenCount).toBe(0);
    expect(restored.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      isHidden: false, content: "Guest note",
    });
  });

  it("freezes read-only at expiry, supports additive extend/reopen, and lets only the host delete", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const oldCache = await createCache({ slug, ttlHours: 1, prompt: "Old flock" });
    const guest = await joinCache(slug, {}, {});
    const guestAuth = { authorToken: guest.authorToken };
    const hostAuth = { hostToken: oldCache.hostToken };
    await updateSlot(slug, guestAuth, { content: "Old note" });
    await toggleVote(slug, { authorToken: oldCache.authorToken }, guest.slotId);

    const expiry = Date.parse(oldCache.view.expiresAt);
    vi.setSystemTime(expiry - 1);
    expect((await readView()).isFrozen).toBe(false);

    // At expiry, flock freezes read-only instead of vanishing
    vi.setSystemTime(expiry);
    const frozenView = await readView();
    expect(frozenView).toMatchObject({
      prompt: "Old flock",
      isFrozen: true,
    });
    expect(frozenView.slots.find(({ id }) => id === guest.slotId)?.content).toBe("Old note");
    await expect(updateSlot(slug, guestAuth, { content: "Blocked edit" })).rejects.toMatchObject({
      status: 423, code: "CACHE_FROZEN",
    });
    await expect(joinCache(slug, {}, {})).rejects.toMatchObject({
      status: 423, code: "CACHE_FROZEN",
    });
    await expect(toggleVote(slug, guestAuth, guest.slotId)).rejects.toMatchObject({
      status: 423, code: "CACHE_FROZEN",
    });

    // Free flock cannot extend past 24h from creation, but can extend within 24h
    await expect(updateHostSettings(slug, hostAuth, { extendHours: 24 })).rejects.toMatchObject({
      status: 403, code: "PRO_REQUIRED",
    });

    const freeExtended = await updateHostSettings(slug, hostAuth, { extendHours: 6 });
    expect(freeExtended.isFrozen).toBe(false);
    expect(Date.parse(freeExtended.expiresAt)).toBe(expiry + 6 * 3_600_000);

    // Once linked to a Pro user, additive extendHours works past 24h
    await updateUserBilling("pro-host-1", { plan: "pro", subscriptionStatus: "active" });
    await claimCacheHost(slug, { ...hostAuth, userId: "pro-host-1" });
    const proAuth: AuthContext = { userId: "pro-host-1" };

    const extended = await updateHostSettings(slug, proAuth, { extendHours: 24 });
    expect(extended.isFrozen).toBe(false);
    expect(Date.parse(extended.expiresAt)).toBe(expiry + 30 * 3_600_000);

    // Extending again adds to the existing future expiresAt
    const extendedAgain = await updateHostSettings(slug, proAuth, { extendHours: 24 });
    expect(Date.parse(extendedAgain.expiresAt)).toBe(expiry + 54 * 3_600_000);

    // Non-host cannot delete
    await expect(deleteCache(slug, guestAuth)).rejects.toMatchObject({
      status: 403, code: "HOST_REQUIRED",
    });

    // Previous anonymous host token was rotated on claim, so it can no longer delete the flock
    await expect(deleteCache(slug, hostAuth)).rejects.toMatchObject({
      status: 403,
      code: "HOST_REQUIRED",
    });

    // Claiming host can permanently delete, freeing the slug for reuse
    await expect(deleteCache(slug, proAuth)).resolves.toEqual({ slug });
    expect(await getCacheView(slug, {})).toEqual({ status: "not_found" });

    const replacement = await createCache({ slug, prompt: "New flock" });
    expect(replacement.view.slots).toHaveLength(1);
    expect(replacement.view.slots[0]).toMatchObject({ content: "", voteCount: 0 });
    expect(replacement.view.slots[0].id).not.toBe(oldCache.view.slots[0].id);
  });

  it("defaults to 1h lifespan, enforces 1h minimum, and clamps out-of-range TTLs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));
    const startMs = Date.now();

    // Omitting ttlHours defaults to 1h (and sub-1h values clamp up to 1h)
    const defaultRoom = await createCache({ slug, prompt: "1h default" });
    expect(Date.parse(defaultRoom.view.expiresAt)).toBe(startMs + 60 * 60_000);

    const extended = await updateHostSettings(
      slug,
      { hostToken: defaultRoom.hostToken },
      { extendHours: 0.25 }
    );
    expect(Date.parse(extended.expiresAt)).toBe(startMs + 2 * 60 * 60_000);

    // Values below 1h clamp up to 1h; free flocks cap at 24h, Pro clamps to 720h
    const clampedMin = await updateHostSettings(
      slug,
      { hostToken: defaultRoom.hostToken },
      { ttlHours: 0.05 }
    );
    expect(Date.parse(clampedMin.expiresAt)).toBe(startMs + 60 * 60_000);

    await expect(
      updateHostSettings(slug, { hostToken: defaultRoom.hostToken }, { ttlHours: 999 })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    await updateUserBilling("pro-clamp-user", { plan: "pro", subscriptionStatus: "active" });
    await claimCacheHost(slug, { hostToken: defaultRoom.hostToken, userId: "pro-clamp-user" });
    const clampedMax = await updateHostSettings(
      slug,
      { userId: "pro-clamp-user" },
      { ttlHours: 999 }
    );
    expect(Date.parse(clampedMax.expiresAt)).toBe(startMs + 720 * 3_600_000);
  });

  it("supports creating, reading, and posting in a 12-word secret flock", async () => {
    const secret = await createCache({
      wordCount: 12,
      displayName: "Vault Host",
      prompt: "Secret sync",
    });
    expect(secret.slug.split("-")).toHaveLength(12);

    const posted = await updateSlot(
      secret.slug,
      { authorToken: secret.authorToken },
      { content: "Only people with the 12 words know this room." }
    );
    expect(posted.view.slug).toBe(secret.slug);
    expect(posted.view.slots[0].content).toBe("Only people with the 12 words know this room.");

    const loaded = await getCacheView(secret.slug, { authorToken: secret.authorToken });
    expect(loaded).toMatchObject({ status: "ok", view: { slug: secret.slug } });
  });

  it("persists each author's update when multiple authors write concurrently", async () => {
    const host = await createCache({ slug, displayName: "Host" });
    const authors = [{ authorToken: host.authorToken, slotId: host.view.slots[0].id }];
    for (let i = 0; i < 11; i++) {
      authors.push(await joinCache(slug, {}, { displayName: `Guest ${i + 1}` }));
    }
    const before = await readView();
    expect(new Set(before.slots.map(({ colorId }) => colorId)).size).toBe(12);

    const writes = await Promise.allSettled(authors.map(({ authorToken }, i) =>
      updateSlot(slug, { authorToken }, { content: `Concurrent note ${i + 1}` })
    ));
    for (const write of writes) {
      expect(write).toMatchObject({ status: "fulfilled", value: { created: false } });
    }

    const view = await readView();
    expect(view.slots).toHaveLength(authors.length);
    for (const [i, author] of authors.entries()) {
      expect(view.slots.find(({ id }) => id === author.slotId)).toMatchObject({
        content: `Concurrent note ${i + 1}`,
        colorId: before.slots.find(({ id }) => id === author.slotId)?.colorId,
      });
    }
  });

  it("allows only one concurrent creation of the same slug", async () => {
    const results = await Promise.allSettled([
      createCache({ slug, prompt: "First room" }),
      createCache({ slug, prompt: "Second room" }),
    ]);
    const winners = results.filter((result) => result.status === "fulfilled");
    expect(winners).toHaveLength(1);
    expect(results).toContainEqual(expect.objectContaining({
      status: "rejected", reason: expect.objectContaining({ status: 409, code: "SLUG_TAKEN" }),
    }));
    const persisted = await readView();
    expect(persisted.prompt).toBe(winners[0].value.view.prompt);
    expect(persisted.slots.map(({ id }) => id)).toEqual([winners[0].value.view.slots[0].id]);
  });

  it("patches only supplied fields on updateSlot and performs atomic appends", async () => {
    const host = await createCache({ slug, displayName: "Initial Name" });
    const auth = { authorToken: host.authorToken };

    await updateSlot(slug, auth, { content: "Line 1" });
    // Renaming without supplying content must not erase content
    await updateSlot(slug, auth, { displayName: "Renamed Host" });
    // Updating content without supplying displayName must not reset displayName
    await updateSlot(slug, auth, { content: "Line 2", append: true });

    const view = await readView(auth);
    expect(view.slots[0]).toMatchObject({
      displayName: "Renamed Host",
      content: "Line 1\nLine 2",
    });

    // Hiding a slot clears any existing pinned AI summary
    const guest = await joinCache(slug, {}, { displayName: "Guest" });
    await updateSlot(slug, { authorToken: guest.authorToken }, { content: "Guest secret" });
    await updateHostSettings(slug, { hostToken: host.hostToken }, {
      pinnedAiSummary: {
        mode: "summary",
        title: "Executive Summary",
        content: "Summary including Guest secret",
        model: "local-outline",
        generatedAt: new Date().toISOString(),
        slotCount: 2,
        isFallback: true,
      },
    });
    expect((await readView()).pinnedAiSummary).not.toBeNull();

    await updateHostSettings(slug, { hostToken: host.hostToken }, { hideSlotId: guest.slotId });
    expect((await readView()).pinnedAiSummary).toBeNull();
  });
});
