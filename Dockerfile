FROM gcc:13-bookworm AS builder

WORKDIR /build
COPY backend/include ./backend/include
COPY backend/src ./backend/src
COPY backend/vendor ./backend/vendor

RUN g++ -std=c++17 -O2 -Wall -Wextra -static-libstdc++ -static-libgcc -Ibackend/include -Ibackend/vendor backend/src/main.cpp -o /build/lostfound -pthread

FROM debian:bookworm-slim

WORKDIR /app
COPY --from=builder /build/lostfound /app/lostfound
COPY web /app/web
RUN mkdir -p /app/data

ENV PORT=8080
EXPOSE 8080

CMD ["/app/lostfound"]
