# Deploying Lost & Found to Render (Public 24/7 URL)

This project is ready to deploy as a single Docker web service on **Render** (serving both the C++17 REST API and the `web/` frontend over HTTPS).

## 1. Push `d:\project` to GitHub

1. Create a new repository on GitHub (e.g. `university-lost-and-found`).
2. Run inside `d:\project`:
   ```bash
   git init
   git add .
   git commit -m "Lost & Found C++17 backend + static web frontend"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/university-lost-and-found.git
   git push -u origin main
   ```
   *(Make sure `backend/vendor/httplib.h` and `backend/vendor/json.hpp` are included — `.gitignore` keeps them tracked.)*

## 2. Deploy on Render

1. Sign in to [https://render.com](https://render.com) with GitHub.
2. Click **New +** → **Web Service** (or **Blueprint** to auto-read `render.yaml`).
3. Select your GitHub repository:
   - **Runtime:** `Docker`
   - **Dockerfile Path:** `./Dockerfile`
   - **Health Check Path:** `/api/stats`
   - **Instance Type:** `Free`
4. Under **Environment Variables**, set:
   - `LOSTFOUND_ADMIN_KEY` = your chosen admin password (for example, a strong secret instead of `admin123`).
5. Click **Create Web Service**.

Render will compile `backend/src/main.cpp` inside Linux (`gcc:13-bookworm`), bundle `web/`, and give you a public `https://...onrender.com` URL that works on any phone or computer.

> **Note on Render Free Tier:** Free services spin down after 15 minutes of inactivity and restart with the 8 seeded items + 2 claims unless you attach a paid Render Persistent Disk mounted at `/app/data`.
