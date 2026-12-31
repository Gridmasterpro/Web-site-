# Figma Homepage ↔ Code Reconciliation

**Figma file:** "Grid master" (`OqXVJRUl0zrlmLQCbE1kav`) — frame `2:2` "Grid Master Solar · Desktop homepage" (1440×3767)
**Code:** `frontend/pages/HomePage.jsx` + `frontend/components/Hero.jsx`, content from `frontend/data/solarData.js`
**Date:** 2026-12-31

## Verdict

Yes — the repo can take the Figma homepage to the next level. The code is already
ahead of the design: it contains a full hero section (missing in Figma), working
CTAs, and all copy driven from a single source of truth (`solarData.js`).
The fixes belong **in Figma**, not in the code. Code changes are optional polish only.

> Note: Figma access from the agent session is read-only and currently rate-limited,
> so the fixes below must be applied in the Figma app. Copy is given verbatim from
> `solarData.js` so it can be pasted directly.

## Section-by-section gap analysis

Figma section order/heights: Navigation 84 → Project metrics 216 → Services 777 →
How it works 519 → Explore 500 → Client reviews 763 → Free site audit 480 → Footer 428.
Code order: Hero → Trust stats → Services → How it works → Explore → Testimonials → CTA → Footer.

| # | Section | Figma | Code | Action |
|---|---------|-------|------|--------|
| 1 | Hero | ❌ Missing — page jumps nav → metrics | Full hero with headline, CTAs, badges, engineer trust banner, "System Design Quick Matrix" card | **Add hero to Figma** (copy below). Biggest gap. |
| 2 | Project metrics | 1,250+ / 380+ MW / 99.4% / 8+ yrs; amber gradient numbers; 1px dividers; radial glow | Same 4 stats from `COMPANY_INFO`; gradient text; rounded card grid | ✅ Aligned. No change either side. |
| 3 | Navigation | Logo + tagline "Design • Installation • Integration"; active "Home" pill, amber underline | Same logo/tagline/active style + Book Now + theme toggle + visiting-card button | Add **Book Now** + theme toggle to Figma for parity. |
| 4 | Services | 3 cards | 3 cards from `SERVICES_LIST` + "View all services" | ✅ Aligned. Verify titles/subtitles match `solarData.js`. |
| 5 | How it works | 4 steps | Free Site Audit → CAD Design & Quote → Installation → Grid Integration | ✅ Aligned. |
| 6 | Explore | 4 cards | Design Samples / Equipment & Prices / Calculator / Engineering Team | ✅ Aligned. |
| 7 | Client reviews | 3 reviews | 3 from `TESTIMONIALS` | ✅ Aligned. Use exact names/quotes from `solarData.js`. |
| 8 | Free site audit (CTA) | CTA band | `CallToAction`: "Book Free Site Audit" + phone | ✅ Aligned. |
| 9 | Footer | Footer, amber top border | 4-column footer (brand, nav, purposes, HQ contact) | ✅ Aligned. |
| 10 | Theme | Dark only | Dark + light via `html[data-theme]` (`frontend/index.css`) | Optional: add a light-mode frame later. No code change. |

## Figma fix checklist (apply in the Figma app)

### 1. Add the missing Hero section (between Navigation and Project metrics)

Copy from `frontend/components/Hero.jsx` / `solarData.js`:

- **Badge:** `GRID MASTER • Advanced Solar Systems Engineering`
- **H1:** `Solar Designing, Installation & Integration for Homes & Buildings.`
  ("Installation & Integration" in amber gradient)
- **Sub:** "Transform your property with precision 3D CAD rooftop layouts, yield
  simulation, equipment selection, and turnkey electrical grid integration. Lead
  engineered by GANDHAMANENI GOUTHAM (Head Engineer — Solar Designing Engineer &
  Electrical Engineer) and Ashish Kumar (Solar Designer Engineer)."
- **Scope badges:** Home & Residential Solar · Commercial Buildings & Microgrids ·
  Smart Energy Storage Integration
- **Primary CTA:** `Book Solar Installation` (amber gradient button)
- **Secondary CTA:** `Explore Design Samples`
- **Trust banner:** GANDHAMANENI GOUTHAM — HEAD ENGINEER — "Solar Designing Engineer &
  Electrical Engineer (+91 7200745180) • Supported by Ashish Kumar (Solar Designer)."
  + "View GANDHAMANENI GOUTHAM's Visiting Card"
- **Right card:** "Grid Master Interactive Engine — System Design Quick Matrix"
  - Home Solar Systems — "5 kW to 20 kW residential hybrid designs, 100% electricity
    bill offsets & zero-maintenance battery banks."
  - Building & Industrial Purpose — "50 kW to 2+ MW commercial rooftop BIPV,
    high-voltage transformer hooks, and peak demand shaving."
  - Certified Engineering Seal — "Every CAD design and Single Line Electrical Diagram
    is signed off by Head Engineer GANDHAMANENI GOUTHAM."
  - Mini stats: 1,250+ Projects · 380+ MW Capacity · 99.4% Satisfaction
  - Button: `Request Instant Site Inspection & Design`

### 2. Navigation — add missing controls

- Add amber gradient **Book Now** button (right side).
- Add theme toggle (sun/moon) next to it.
- Keep existing: logo tile, "GRIDMASTER" (MASTER in amber), tagline
  "Design • Installation • Integration", active "Home" pill with amber underline.

### 3. Verify copy against `solarData.js` (single source of truth)

- Stats: `projectsCompleted: "1,250+"`, `totalMegawatts: "380+ MW"`,
  `customerSatisfaction: "99.4%"`, `founded: "2018"` → "8+ yrs" is derived. ✅ Already match.
- Services (first 3 of `SERVICES_LIST`):
  1. "Solar System Designing & 3D Simulation" — "Custom CAD Layouts, PVsyst & Shading Simulations"
  2. "Turn-Key Solar Installation" — "Precision Hardware Mounting & Inverter Setup"
  3. "High-Voltage Grid Integration & Net Metering" — "Utility Disconnect, Bi-directional Meters & SCADA"
- How it works: Free Site Audit / CAD Design & Quote / Installation / Grid Integration.
- Explore: Design Samples / Equipment & Prices / System Calculator / Engineering Team.
- Reviews: Dr. Rajeshwar Rao (15 kW, Jubilee Hills) · Vikramaditya Verma (500 kW, Gachibowli) ·
  Meera Subramanian (220 kW, HITEC City).
- CTA: "Ready to switch to solar?" + "Book Free Site Audit" + "Call +91 72007 45180".
- Footer contact: `contactgridmaster@gmail.com`, `+91 72007 45180`,
  "Solar Tech Park, Suite 402, Clean Energy Corridor, Hyderabad / Global HQ".

### 4. Design tokens (already captured from Figma)

- Page bg navy `rgb(4,8,23)`; alt section bg `rgb(12,18,33)`; accent amber
  `rgb(255,191,25)`; muted text `rgb(148,163,184)`; section borders `rgb(24,33,50)`;
  footer border `rgb(54,42,25)`.
- Type: Inter 400/500/900. Stat numbers Inter Black 36px with amber gradient
  `#FFF2B8 → #FFD52A → #FFAD0B`; labels Inter Bold 12px, letter-spacing 1.2, uppercase.

## Code update recommendation

**No functional code changes required.** The site already implements everything the
Figma design shows, plus the hero and light theme the design lacks.

Optional cosmetic polish (only if you want pixel-parity with Figma):
1. Restyle the stats band as a full-width band with 1px dividers + radial amber glow
   (currently a rounded card grid) — `frontend/pages/HomePage.jsx`.
2. Match the nav active-link 2px bottom-border style exactly — `frontend/components/Navbar.jsx`.

## Next steps

1. Apply the Figma fixes above (hero + nav controls + copy check).
2. Re-export / share the updated frame; re-run this comparison to confirm parity.
3. Decide whether to do the optional code polish (items 1–2 above).
