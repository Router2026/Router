@echo off
rem Starts backend + frontend dev servers and opens the dev monitor at http://localhost:4000
rem Close this window or press Ctrl+C to stop everything.
cd /d "%~dp0"
title Router Dev Monitor
node dev-monitor\server.mjs %*
