@echo off
chcp 65001 >nul
setlocal
set PYTHONUTF8=1

pushd "%~dp0..\Source"
if not exist ".venv\Scripts\python.exe" (
    echo [LOI] Chua tim thay moi truong ao .venv!
    echo Vui long chay file 1_Cai_Dat_Moi_Truong.bat truoc.
    popd
    pause
    exit /b 1
)

echo Dang khoi dong ung dung Web (Giao dien Apple Bento 100vh) tai http://127.0.0.1:8501 ...
".venv\Scripts\python.exe" server.py
popd
pause
