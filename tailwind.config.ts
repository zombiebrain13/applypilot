import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    extend: {
      colors: {
        bg: "#f1ede4",
        panel: "#faf7f0",
        border: "rgba(10, 10, 10, 0.08)",
        muted: "#6b6862",
        brand: "#d4ff3a",
        brand2: "#1a1a1a",
        success: "#33d69f",
        warning: "#facc15",
        danger: "#f43f5e"
      },
      boxShadow: {
        glow: "0 20px 60px rgba(10, 10, 10, 0.08)",
        card: "none"
      },
      backgroundImage: {
        hero:
          "radial-gradient(circle at 12% 8%, rgba(212, 255, 58, 0.18), transparent 22%), radial-gradient(circle at 92% 88%, rgba(255, 208, 216, 0.28), transparent 26%), linear-gradient(180deg, #f1ede4 0%, #f1ede4 100%)"
      }
    }
  },
  plugins: []
};

export default config;
