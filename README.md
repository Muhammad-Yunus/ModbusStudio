<div align="center">

# Modbus Studio

**A modern, QModMaster-inspired Modbus TCP explorer for PLCs and industrial gateways.**

Connect directly to Moxa MGate gateways, Siemens/Schneider PLCs, or any Modbus TCP slave on port `502` — inspect registers live, toggle coils, plot multi-format trends, and capture raw MBAP/PDU hex frames.

<p>
  <img src="https://img.shields.io/badge/React-19-315EFF?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-111111?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8.3-FFCF33?style=flat-square&logo=vite&logoColor=111111" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Express-4.21-111111?style=flat-square&logo=express&logoColor=white" alt="Express" />
  <img src="https://img.shields.io/badge/Modbus_TCP-FC01--FC16-315EFF?style=flat-square" alt="Modbus TCP FC01-FC16" />
</p>

</div>

---

## Screenshots

### Target Connection Screen
![Modbus Studio — Connect Screen](docs/landing-connect.png)

### Explorer Workspace & Live Inspector
![Modbus Studio — Explorer Workspace](docs/explorer-workspace.png)

---

## Highlights

- **Real Modbus TCP Socket Pool** — Persistent Node.js `net.Socket` connections with keep-alive, `TCP_NODELAY`, per-target command serialization, idle cleanup, and strict MBAP/PDU response validation (`txId`, `protocolId`, `unitId`, byte counts, write echoes).
- **QModMaster-Style Register Exploration** — Read Holding (`FC03`), Input (`FC04`), Coils (`FC01`), and Discrete Inputs (`FC02`) with single-shot reads and continuous polling.
- **Set Control & Writing** — Write single/multiple holding registers (`FC06` / `FC16`), force coils (`FC05`) via animated rocker switches, send momentary pulses, and flip individual bits in the 16-bit inspector matrix.
- **Universal Data Decoding & Live Trend Chart** — Switch on the fly between `UINT16`, `INT16`, `HEX`, `BIN`, `FLOAT32`, and `UINT32` with configurable byte/word order (`AB CD`, `CD AB`, `BA DC`, `DC BA`). Digital coils plot as step waves; signed values render a zero reference line.
- **Bus Frame Monitor & Server Trace** — Live TX/RX/ERR hex frame capture plus structured backend trace logs for runtime diagnostics.
- **Built-in Demo PLC** — Simulated Moxa MGate MB3180 (`demo://moxa-mb3180`) with 24 live registers for exploring workflows without physical hardware.
- **Portable Register Maps** — Export watch lists to CSV or JSON, import JSON maps, and persist saved profiles per browser.
- **Light & Dark Mode** — Full dual-theme support with high-contrast borders and tabular numerals.

---

## Project Structure

```text
modbus-studio/
├── docs/
│   ├── landing-connect.png          # Connect screen screenshot
│   └── explorer-workspace.png       # Workspace & inspector screenshot
├── src/
│   ├── components/
│   │   ├── Header.tsx               # Top app bar (theme toggle, monitor, connection)
│   │   ├── LandingView.tsx          # Single-screen connect card + Saved Profiles modal
│   │   ├── Modals.tsx               # Target connection settings & Add Register dialogs
│   │   ├── ModbusLogo.tsx           # Brand SVG wordmark
│   │   ├── RegisterChart.tsx        # Universal SVG trend & digital step-wave chart
│   │   ├── RegisterInspectorPanel.tsx # Scope views, bit matrix, Set Control, Export & logs
│   │   ├── RegisterListPanel.tsx    # Filterable register list & QModMaster scan bar
│   │   ├── RockerSwitch.tsx         # Tactile ON/OFF coil switch
│   │   ├── Toast.tsx                # Non-blocking action notifications
│   │   └── ZigzagDivider.tsx        # Sky-to-cream sawtooth horizon divider
│   ├── lib/
│   │   ├── demoProfiles.ts          # Built-in Demo PLC profile & initial demo registers
│   │   ├── modbusFormat.ts          # Formatters, byte-order decoders, write encoders, CSV helper
│   │   └── modbusTypes.ts           # Shared TypeScript interfaces
│   ├── App.tsx                      # Application state, polling orchestration & API wiring
│   ├── index.css                    # Tailwind CSS v4 tokens & light/dark theme variables
│   └── main.tsx                     # React entry point
├── server.ts                        # Express server + persistent Modbus TCP client pool & demo sim
├── index.html                       # HTML shell & typography imports
├── package.json                     # Scripts & dependencies
├── tsconfig.json                    # TypeScript configuration
└── vite.config.ts                   # Vite build & Tailwind plugin config
```

---

## System Architecture

Because browsers cannot open raw TCP sockets directly, **Modbus Studio** splits into a React frontend and a lightweight Express bridge that handles native Modbus TCP framing on your local machine or plant network.

```mermaid
flowchart LR
    subgraph Browser["Browser (React 19 SPA)"]
        UI[Connect Card & Explorer UI]
        Chart[Register Chart & Bit Inspector]
        Store[(localStorage<br/>Profiles & Maps)]
        UI <--> Store
        UI --> Chart
    end

    subgraph Server["Node.js Backend (server.ts)"]
        API[Express REST API<br/>/api/modbus/*]
        Pool[Persistent TCP Socket Pool<br/>Serialized Queue & MBAP Validator]
        Logs[(Ring Buffer Trace Logs)]
        Demo[Simulated Moxa MB3180<br/>demo://moxa-mb3180]
        API --> Pool
        API --> Demo
        Pool --> Logs
    end

    subgraph Field["Industrial Network"]
        PLC[Moxa MGate / PLC<br/>TCP Port 502]
    end

    UI -- "HTTP JSON" --> API
    Pool -- "Raw Modbus TCP (MBAP + PDU)" --> PLC
```

### Backend Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/modbus/connect` | Open or verify a persistent TCP connection to `host:port` (or demo mode) |
| `POST` | `/api/modbus/disconnect` | Close and remove a target socket from the pool |
| `POST` | `/api/modbus/read` | Execute `FC01`, `FC02`, `FC03`, or `FC04` read with optional 1× reconnect retry |
| `POST` | `/api/modbus/write` | Execute `FC05`, `FC06`, `FC15`, or `FC16` write with echo verification (never auto-retried) |
| `POST` | `/api/modbus/demo/reset` | Reset the built-in simulated gateway registers |
| `GET` | `/api/modbus/health` | Inspect active pooled socket count and server status |
| `GET` | `/api/modbus/logs` | Fetch recent structured backend trace entries |
| `DELETE` | `/api/modbus/logs` | Clear the in-memory backend trace ring buffer |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 7, Tailwind CSS v4, Lucide React |
| **Typography** | Plus Jakarta Sans, JetBrains Mono (hex frames & numeric readouts) |
| **Build Tooling** | Vite 8, esbuild, tsx |
| **Backend** | Express 4, Node.js native `net.Socket` (Modbus TCP framing) |
| **Persistence** | Browser `localStorage` (saved target profiles & register maps) |

---

## How to Build

### Prerequisites
- **Node.js** `20+` (recommended)
- **npm** `10+`

### 1. Install dependencies
```bash
npm install
```

### 2. Run in development
Starts the Express server with Vite middleware on `http://localhost:3000`:
```bash
npm run dev
```

### 3. Type-check & create production build
```bash
npm run lint
npm run build
```

This compiles the frontend into `dist/` and bundles `server.ts` into `dist/server.js`.

### 4. Start the production build
```bash
npm start
```

---

## How to Deploy

> **Network Note:** To communicate with real PLCs or Moxa gateways on private subnets (for example `192.168.127.254:502`), deploy Modbus Studio on a PC, industrial IPC, or VM with direct LAN/VPN routing to port `502`. Cloud hosts without plant-network access can still run the built-in **Demo PLC** mode.

### On-Prem / Local PC (Node.js)
1. Copy the repository to the host machine and build:
   ```bash
   npm ci
   npm run build
   ```
2. Configure environment variables (see `.env.example`):
   ```bash
   export PORT=3000
   export NODE_ENV=production
   ```
3. Run the bundled server:
   ```bash
   npm start
   ```
4. Open `http://<host-ip>:3000` from any workstation browser on the same network.

### Keeping it Running (`pm2` example)
```bash
pm2 start dist/server.js --name modbus-studio
pm2 save
```

### Removing `public/assets/aistudio/` from an existing Git remote
If temporary assets in `public/assets/aistudio/` were already pushed before `.gitignore` was updated, untrack them once from your local clone:
```bash
git rm -r --cached public/assets/aistudio
git commit -m "chore: stop tracking public/assets/aistudio"
git push
```

---

## License

Apache-2.0
