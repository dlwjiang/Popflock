import { ImageResponse } from "next/og";

export const alt =
  "Popflock — Pop-up group rooms by two-word code or QR. No signup, polls, screenshots, AI Recaps & Bot API.";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const FEATURE_PILLS = [
  "No signup or app",
  "Live polls",
  "Screenshots & URL chips",
  "AI Recaps",
  "Zero-SDK Bot API",
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          backgroundColor: "#FAF8F5",
          backgroundImage:
            "radial-gradient(circle at 92% 14%, rgba(24, 180, 139, 0.14), transparent 42%), radial-gradient(circle at 86% 88%, rgba(224, 103, 61, 0.14), transparent 44%)",
          color: "#161411",
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        {/* Top bar: Brand mark + two-word room code badge */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "16px",
            }}
          >
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                backgroundImage:
                  "linear-gradient(135deg, #202024 0%, #111114 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 6px 20px rgba(22, 20, 17, 0.14)",
              }}
            >
              <svg
                width="44"
                height="44"
                viewBox="0 0 64 64"
                fill="none"
              >
                <path
                  d="M 10.5 31.5 C 15.5 21, 23.5 19.5, 27 25 C 29 17.5, 35.5 13, 42 15 C 35.5 18.5, 31 24, 27.5 31 C 22.8 26.5, 16.5 28, 10.5 31.5 Z"
                  fill="#18B48B"
                />
                <path
                  d="M 27.5 51 C 31.5 43, 38.5 41.5, 42 45.5 C 43.5 39.5, 49.5 36, 55 38 C 49.5 40.8, 45.2 45.2, 42.5 51 C 38.5 47.5, 33 48.2, 27.5 51 Z"
                  fill="#E0673D"
                />
                <path
                  d="M 15.5 44.5 C 22.5 31, 33.5 28.5, 38.5 35 C 41 23, 48.5 15.5, 57 16.5 C 48.5 22, 43 31, 38.5 42 C 32 36.5, 23.5 39, 15.5 44.5 Z"
                  fill="#16161A"
                  stroke="#16161A"
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
                <path
                  d="M 15.5 44.5 C 22.5 31, 33.5 28.5, 38.5 35 C 41 23, 48.5 15.5, 57 16.5 C 48.5 22, 43 31, 38.5 42 C 32 36.5, 23.5 39, 15.5 44.5 Z"
                  fill="#FAF8F5"
                />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "30px",
                  fontWeight: 700,
                  letterSpacing: "-0.03em",
                  color: "#161411",
                }}
              >
                Popflock
              </span>
              <span
                style={{
                  fontSize: "15px",
                  fontWeight: 500,
                  color: "#6B655D",
                  letterSpacing: "0.02em",
                }}
              >
                INSTANT POP-UP GROUP ROOMS
              </span>
            </div>
          </div>

          {/* Spoken two-word code badge */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "12px 22px",
              borderRadius: "999px",
              backgroundColor: "#FFFFFF",
              border: "1.5px solid #E5DFD5",
              boxShadow: "0 4px 16px rgba(22, 20, 17, 0.05)",
            }}
          >
            <div
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "999px",
                backgroundColor: "#18B48B",
                display: "flex",
              }}
            />
            <span
              style={{
                fontSize: "22px",
                fontWeight: 600,
                fontFamily: "monospace",
                color: "#161411",
                letterSpacing: "-0.01em",
              }}
            >
              /amber-otter
            </span>
            <span
              style={{
                fontSize: "14px",
                fontWeight: 600,
                color: "#E0673D",
                backgroundColor: "rgba(224, 103, 61, 0.1)",
                padding: "4px 10px",
                borderRadius: "999px",
              }}
            >
              OR QR
            </span>
          </div>
        </div>

        {/* Main headline & value prop */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "1020px",
          }}
        >
          <div
            style={{
              fontSize: "62px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.035em",
              color: "#161411",
              display: "flex",
              flexWrap: "wrap",
            }}
          >
            Pop-up group rooms by two-word code or QR.
          </div>
          <div
            style={{
              fontSize: "26px",
              fontWeight: 400,
              lineHeight: 1.4,
              color: "#4E4942",
              display: "flex",
            }}
          >
            No signup required — live chat, polls, screenshots, AI Recaps &amp; Bot API for humans and AI agents.
          </div>
        </div>

        {/* Bottom feature pills + domain */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            paddingTop: "24px",
            borderTop: "1px solid #E5DFD5",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            {FEATURE_PILLS.map((label, index) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "8px 14px",
                  borderRadius: "999px",
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E5DFD5",
                  fontSize: "16px",
                  fontWeight: 500,
                  color: "#2C2925",
                }}
              >
                <div
                  style={{
                    width: "7px",
                    height: "7px",
                    borderRadius: "999px",
                    backgroundColor: index % 2 === 0 ? "#18B48B" : "#E0673D",
                    display: "flex",
                  }}
                />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
