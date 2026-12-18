import { describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
  const value: { SUPABASE_URL: string; MEDIA_PROXY_PATH?: string } = {
    SUPABASE_URL: "https://ref.supabase.co",
    MEDIA_PROXY_PATH: "/media",
  };
  return value;
});
vi.mock("varlock/env", () => ({ ENV: env }));

import { playbackSrc } from "./media";

const FILE =
  "https://ref.supabase.co/storage/v1/object/public/game-media/siq/abc/0001.mp4";

describe("playbackSrc (the media cache)", () => {
  it("loads the game-media bucket through this site's cache", () => {
    expect(playbackSrc(FILE)).toBe("/media/siq/abc/0001.mp4");
  });

  it("leaves other URLs alone", () => {
    expect(playbackSrc("https://upload.wikimedia.org/a.png")).toBe(
      "https://upload.wikimedia.org/a.png",
    );
    expect(
      playbackSrc(
        "https://other.supabase.co/storage/v1/object/public/game-media/x.png",
      ),
    ).toBe(
      "https://other.supabase.co/storage/v1/object/public/game-media/x.png",
    );
  });

  it("is off without MEDIA_PROXY_PATH (dev, tests)", () => {
    env.MEDIA_PROXY_PATH = undefined;
    expect(playbackSrc(FILE)).toBe(FILE);
    env.MEDIA_PROXY_PATH = "/media";
  });
});
