# Chamora frontend

React 19 + TypeScript + Vite. Google Sans Flex (self-hosted via Fontsource), TanStack Query, React Router.

```bash
npm ci
npm run dev        # http://localhost:5173, proxies /api -> :8000 and /compare-api -> :8030
npm test           # vitest
npm run build      # type-check + production bundle in dist/
```

The browser calls `VITE_API_BASE` (default `/api/v1`) and `VITE_COMPARE_BASE` (default `/compare-api`).
Serve `dist/` behind the same origin as the APIs, or set those two variables to full URLs at build time
and add the frontend origin to the backends' `FRONTEND_ORIGINS`.
