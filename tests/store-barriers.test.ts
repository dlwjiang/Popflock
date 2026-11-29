import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCache,
  getCacheView,
  joinCache,
  toggleVote,
  updateHostSettings,
  updateSlot,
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

describe("blind mode and voting", () => {
  it("redacts other authors' content server-side until the host reveals it", async () => {
    const host = await createCache({ slug, isBlind: true });
    const guest = await joinCache(slug, {}, {});
    const draft = "Take the north ridge";
    await updateSlot(slug, { authorToken: guest.authorToken }, { content: draft });

    for (const auth of [{}, { hostToken: host.hostToken }]) {
      const sealed = await readView(auth);
      expect(sealed.isBlind).toBe(true);
      expect(sealed.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
        isMasked: true, isMine: false, content: "", contentLength: 0, maskedSize: "short",
      });
      expect(JSON.stringify(sealed)).not.toContain(draft);
    }
    const ownView = await readView({ authorToken: guest.authorToken });
    expect(ownView.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      isMasked: false, isMine: true, content: draft,
    });

    await updateHostSettings(slug, { hostToken: host.hostToken }, { isBlind: false });
    const revealed = await readView();
    expect(revealed.isBlind).toBe(false);
    expect(revealed.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      isMasked: false, content: draft,
    });
  });

  it("locks voting on sealed lanes and allows it after reveal", async () => {
    const host = await createCache({ slug, isBlind: true });
    const guest = await joinCache(slug, {}, {});
    const auth = { authorToken: host.authorToken };

    await expect(toggleVote(slug, auth, guest.slotId)).rejects.toMatchObject({
      status: 409, code: "BLIND_MODE_ACTIVE",
    });
    expect((await readView(auth)).myVotesUsed).toBe(0);

    await updateHostSettings(slug, { hostToken: host.hostToken }, { isBlind: false });
    const voted = await toggleVote(slug, auth, guest.slotId);
    expect(voted.myVotesUsed).toBe(1);
    expect(voted.slots.find(({ id }) => id === guest.slotId)).toMatchObject({
      voteCount: 1, votedByMe: true,
    });
  });

  it("enforces independent vote budgets and restores a vote when toggled off", async () => {
    const host = await createCache({ slug, maxVotesPerAuthor: 1 });
    const first = await joinCache(slug, {}, {});
    const second = await joinCache(slug, {}, {});
    const auth = { authorToken: host.authorToken };

    const voted = await toggleVote(slug, auth, first.slotId);
    expect(voted.myVotesUsed).toBe(1);
    await expect(toggleVote(slug, auth, second.slotId)).rejects.toMatchObject({
      status: 409, code: "VOTE_LIMIT_REACHED",
    });
    const otherVote = await toggleVote(slug, { authorToken: second.authorToken }, first.slotId);
    expect(otherVote.myVotesUsed).toBe(1);
    expect(otherVote.slots.find(({ id }) => id === first.slotId)?.voteCount).toBe(2);

    const removed = await toggleVote(slug, auth, first.slotId);
    expect(removed.myVotesUsed).toBe(0);
    expect(removed.slots.find(({ id }) => id === first.slotId)).toMatchObject({
      voteCount: 1, votedByMe: false,
    });
    await toggleVote(slug, auth, second.slotId);
    expect(await readView(auth)).toMatchObject({
      myVotesUsed: 1,
      slots: expect.arrayContaining([
        expect.objectContaining({ id: first.slotId, voteCount: 1, votedByMe: false }),
        expect.objectContaining({ id: second.slotId, voteCount: 1, votedByMe: true }),
      ]),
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

  it("expires exactly at the TTL and recycles the slug with fresh credentials and slots", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const oldCache = await createCache({ slug, ttlHours: 1, prompt: "Old room" });
    const guest = await joinCache(slug, {}, {});
    await updateSlot(slug, { authorToken: guest.authorToken }, { content: "Old note" });
    await toggleVote(slug, { authorToken: oldCache.authorToken }, guest.slotId);

    const expiry = Date.parse(oldCache.view.expiresAt);
    vi.setSystemTime(expiry - 1);
    expect((await readView()).prompt).toBe("Old room");
    vi.setSystemTime(expiry);
    expect(await getCacheView(slug, {})).toEqual({ status: "not_found" });

    const replacement = await createCache({ slug, prompt: "New room" });
    expect(replacement.view.slots).toHaveLength(1);
    expect(replacement.view.slots[0]).toMatchObject({ content: "", voteCount: 0 });
    expect(replacement.view.slots[0].id).not.toBe(oldCache.view.slots[0].id);
    expect(await readView({ hostToken: oldCache.hostToken, authorToken: guest.authorToken }))
      .toMatchObject({ prompt: "New room", isHost: false, mySlotId: null });
    await expect(updateSlot(slug, { authorToken: guest.authorToken }, { content: "Old note" }))
      .rejects.toMatchObject({ status: 403, code: "INVALID_AUTHOR_TOKEN" });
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
