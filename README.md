# UrbanFlow — Adaptive Multi-Intersection Traffic Simulator

An interactive, deterministic, client-side traffic network simulator built for Smart Cities & Urban Resilience. Compares standard 30s/30s fixed-timer intersections against **UrbanFlow Smart** (Max-Pressure coordinated control, BPR congestion-aware rerouting, and 2-hop Emergency Vehicle Green-Wave preemption).

## Key Features
- **4×4 Signalized City Grid (`I-00`–`I-15`)**: Textured asphalt roads, zebra crosswalks, 3-lamp traffic lights, painted vehicles with brake lights & headlights, and flashing emergency ambulances.
- **Max-Pressure Anti-Spillback Control**: Dynamically balances incoming queues, max wait times (`T_max = 45s`), and downstream saturation (`>= 85%` spillback cutoff).
- **Live Stress-Testing**: Click any internal road to block/reopen it (with Total Isolation Guard), dispatch emergency ambulances, or adjust traffic volume (`0.5x`–`2.5x`).
- **Seeded 180s A/B Benchmark**: Deterministic Twin-Run comparison across identical seeded demand (`SC-01` Rush Hour, `SC-02` Road Closure, `SC-03` Emergency Dispatch) with CSV/JSON export and real-world fuel/CO₂/commuter impact estimates.
- **Procedural Web Audio Engine**: 100% offline city ambience, two-tone ambulance sirens, and tactile barrier/signal audio with navbar mute toggle.

## Local Development
```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run Vitest validation suite (8/8 tests)
npm run build    # TypeScript check + production build
```
