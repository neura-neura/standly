@echo off
powershell -ExecutionPolicy Bypass -File "%~dp0build-installers.ps1" %*
