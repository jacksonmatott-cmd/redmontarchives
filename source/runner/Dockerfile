FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    bash build-essential fp-compiler gawk gcc g++ gfortran ghc git gnucobol3 \
    golang-go guile-3.0 ldc lua5.4 mono-mcs mono-runtime nim node-typescript nodejs \
    ocaml-nox openjdk-17-jdk-headless kotlin scala perl php-cli python3 r-base-core \
    ruby rustc sbcl sqlite3 tcl erlang-base erlang-dev elixir \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 65532 redmont \
    && useradd --no-create-home --home-dir /work/home --uid 65532 --gid 65532 redmont

COPY languages.json execute.py /opt/redmont/
ENV HOME=/work/home TMPDIR=/tmp XDG_CACHE_HOME=/work/cache GOCACHE=/work/cache/go \
    GOPATH=/work/cache/gopath GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local \
    GOFLAGS=-buildvcs=false ERL_FLAGS="+S 2:2 +A 2" LANG=C.UTF-8
WORKDIR /work
USER 65532:65532
ENTRYPOINT ["/usr/bin/python3", "-I", "/opt/redmont/execute.py"]
