import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#1f2437",
        muted: "#7a8299",
        line: "#e9ebf3",
        accent: "#6366f1",
        shell: "#e8ebff",
      },
      boxShadow: {
        card: "0 10px 34px rgba(31, 36, 55, 0.07)",
        shell: "0 24px 70px rgba(76, 81, 145, 0.18)",
      },
      borderRadius: {
        card: "18px",
      },
    },
  },
  plugins: [],
};

export default config;
