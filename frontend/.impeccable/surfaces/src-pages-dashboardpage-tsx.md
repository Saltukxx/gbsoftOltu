---
version: 1
slug: "src-pages-dashboardpage-tsx"
primary_target: "src/pages/DashboardPage.tsx"
related_targets: ["src/components/layout/DashboardLayout.tsx"]
---

# Surface brief: app shell + Genel Durum (Dashboard)

Scope: the authenticated app shell (DashboardLayout) and the Dashboard page as the proof surface; every other page is ported onto the same system afterwards. Mode: Operate.

Audience/job: office staff (başkan, admin, amir) start the day here on desktop; field staff (operatör, kurye, depo) reach their own pages through the same shell on phones. Job: see what is unassigned, broken, low or blocked, and jump to it.

Constraints: Turkish copy; WCAG 2.2 AA; standard web controls; official logo pending (placeholder slot only, never drawn); no fabricated metrics.

## Direction contract

THESIS: Every unit of municipal work is a coupon: a shift, a task, a vehicle's day, a check-out. Coupons are ruled, numbered, perforated, and their state is stamped on them; nothing silently disappears, it gets stamped. Refuses the KPI-card grid with icon tiles and a blue accent.

OWN-WORLD: Kurum laciverti (navy) owns the shell rail and every rule; coupon white sits on a cool stock-grey ground; mühür kırmızısı is reserved for critical, void and the one primary action; karbon moru inks every filled figure (counts, IDs, times). Sofia Sans Condensed caps on tabbed coupon heads and labels, Sofia Sans for body. Hairline navy rules, dashed perforations between coupons, square corners except the coupon notch.

STORY: In one glance the amir sees which coupons carry a stamp (3 BOŞ, ALARM, BLOKE), believes the numbers because each is a real count with its source, and tears into the page that fixes it.

FIRST VIEWPORT: Navy rail left (logo slot, condensed nav, unread counts in carbon numerals). Top: "Bugün · <date>" with weather-free plain date and one red primary action "Vardiya üret" (SUPERVISOR+). Under it the coupon strip: Vardiya, Filo, Görevler, Zimmet coupons, perforated, carbon numerals ~64px, stamp on the exception. Below, two ruled coupon books: Görevler (left, wider) and Araçlar (right), each row an ID in carbon purple, owner, flat stamp state.

FORM: Kupon ve Mühür (jet-age ticket wallet fused with Turkish official stamp culture); dealt challenger, chosen by user over the assigned direction; seed:a9476b562dadd1c8.

SIGNATURE: the coupon strip; a stamp lands once (short scale-in, reduced-motion: none) when a websocket update changes a coupon's state. Phones: coupons stack as a single stub column and the rail becomes a bottom tab bar.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
