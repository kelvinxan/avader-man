@echo off
chcp 65001 >nul
python "%~dp0..\scripts\pack_character_sequence.py" %*
pause
