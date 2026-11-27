import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0a0a0a" }}>
        <svg width="120" height="120" viewBox="0 0 32 32">
          <path d="M5 25 16 7l11 18h-4.8L16 15 9.8 25z" fill="#f5f5f5" />
          <path d="M13.8 25 16 21.5l2.2 3.5z" fill="#e0202f" />
        </svg>
      </div>
    ),
    size,
  );
}
