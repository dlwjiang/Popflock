import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: "40px",
          backgroundImage: "linear-gradient(135deg, #202024 0%, #111114 100%)",
          border: "3px solid rgba(255, 255, 255, 0.12)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="152" height="152" viewBox="0 0 64 64" fill="none">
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
            strokeWidth="3.8"
            strokeLinejoin="round"
          />
          <path
            d="M 15.5 44.5 C 22.5 31, 33.5 28.5, 38.5 35 C 41 23, 48.5 15.5, 57 16.5 C 48.5 22, 43 31, 38.5 42 C 32 36.5, 23.5 39, 15.5 44.5 Z"
            fill="#FAF8F5"
          />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
