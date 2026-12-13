// Norte brand tokens. The single source for docs/brand.md, contrast.mjs and the prototypes.
// Names follow the shadcn set used in app/src/index.css, plus brand, brand-foreground and brand-soft.
export const TOKENS = {
  light: {
    background: "#F3F5F6", foreground: "#14191C",
    card: "#FFFFFF", "card-foreground": "#14191C",
    popover: "#FFFFFF", "popover-foreground": "#14191C",
    primary: "#0B6A8C", "primary-foreground": "#FFFFFF",
    secondary: "#E6EAEC", "secondary-foreground": "#14191C",
    muted: "#E6EAEC", "muted-foreground": "#4F5C64",
    accent: "#DCEFF6", "accent-foreground": "#084B64",
    destructive: "#B5381F",
    border: "#DAE0E3", input: "#7C8990", ring: "#0B6A8C",
    brand: "#0B6A8C", "brand-foreground": "#FFFFFF", "brand-soft": "#DCEFF6",
    "chart-1": "#0B6A8C", "chart-2": "#2A8FB5", "chart-3": "#3D5A80", "chart-4": "#5B8291", "chart-5": "#14191C",
    sidebar: "#FFFFFF", "sidebar-foreground": "#14191C",
    "sidebar-primary": "#0B6A8C", "sidebar-primary-foreground": "#FFFFFF",
    "sidebar-accent": "#DCEFF6", "sidebar-accent-foreground": "#084B64",
    "sidebar-border": "#DAE0E3", "sidebar-ring": "#0B6A8C",
  },
  dark: {
    background: "#101416", foreground: "#EDF2F4",
    card: "#181D20", "card-foreground": "#EDF2F4",
    popover: "#1D2327", "popover-foreground": "#EDF2F4",
    primary: "#66C7E8", "primary-foreground": "#04222E",
    secondary: "#232A2E", "secondary-foreground": "#EDF2F4",
    muted: "#232A2E", "muted-foreground": "#9AA7AE",
    accent: "#123442", "accent-foreground": "#B6E6F6",
    destructive: "#FF8E76",
    border: "#2A3237", input: "#6A7880", ring: "#66C7E8",
    brand: "#66C7E8", "brand-foreground": "#04222E", "brand-soft": "#123442",
    "chart-1": "#66C7E8", "chart-2": "#2F93B8", "chart-3": "#9DB4E0", "chart-4": "#7BA7B5", "chart-5": "#EDF2F4",
    sidebar: "#181D20", "sidebar-foreground": "#EDF2F4",
    "sidebar-primary": "#66C7E8", "sidebar-primary-foreground": "#04222E",
    "sidebar-accent": "#123442", "sidebar-accent-foreground": "#B6E6F6",
    "sidebar-border": "#2A3237", "sidebar-ring": "#66C7E8",
  },
}
export const RADIUS = "0.5rem" // 8px; blocks and sheets use the derived 12px and 16px steps
