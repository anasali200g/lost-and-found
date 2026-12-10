@echo off
setlocal

if not exist vendor mkdir vendor

if not exist vendor\httplib.h (
    echo Downloading cpp-httplib single header...
    curl.exe -fsSL "https://raw.githubusercontent.com/yhirose/cpp-httplib/master/httplib.h" -o vendor\httplib.h
    if errorlevel 1 (
        echo Failed to download vendor\httplib.h
        exit /b 1
    )
)

if not exist vendor\json.hpp (
    echo Downloading nlohmann/json single header...
    curl.exe -fsSL "https://raw.githubusercontent.com/nlohmann/json/develop/single_include/nlohmann/json.hpp" -o vendor\json.hpp
    if errorlevel 1 (
        echo Failed to download vendor\json.hpp
        exit /b 1
    )
)

echo Building lostfound.exe with g++ (C++17)...
g++ -std=c++17 -O2 -Wall -Wextra -static -Iinclude -Ivendor src\main.cpp -o lostfound.exe -lws2_32 -pthread
if errorlevel 1 (
    echo Build failed. Make sure MinGW g++ is installed and on your PATH.
    exit /b 1
)

echo Build succeeded: lostfound.exe
endlocal
