/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        standly: {
          cream: "#fff9ef",
          mint: "#ccfbdd",
          mintDeep: "#16a34a",
          teal: "#0f766e",
          aqua: "#22c55e",
          gold: "#facc15",
          coral: "#fb7185",
          ink: "#0f172a"
        }
      },
      fontFamily: {
        sans: ["Nunito", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Nunito", "ui-sans-serif", "system-ui", "sans-serif"]
      },
      boxShadow: {
        standly: "0 24px 80px rgba(15, 23, 42, 0.14)",
        bubble: "0 16px 0 rgba(15, 23, 42, 0.12)",
        soft: "0 18px 55px rgba(16, 185, 129, 0.18)"
      },
      borderRadius: {
        "4xl": "2rem"
      },
      backgroundImage: {
        "standly-grid":
          "linear-gradient(rgba(15,118,110,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(15,118,110,0.08) 1px, transparent 1px)"
      }
    }
  },
  plugins: []
};
