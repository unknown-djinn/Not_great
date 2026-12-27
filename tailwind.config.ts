import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        swiggy: { DEFAULT: "#FC8019", dark: "#E56F0B", soft: "#FFF1E3" },
        slate2: { 50: "#F7F5F2", 100: "#EFEBE6", 200: "#E2DCD4", 500: "#6B7280", 700: "#3B4351", 900: "#1F2430" },
      },
      fontFamily: {
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "system-ui", "sans-serif"],
      },
      borderRadius: { card: "14px" },
    },
  },
  plugins: [],
};
export default config;
