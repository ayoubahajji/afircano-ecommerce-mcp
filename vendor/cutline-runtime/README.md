# Cutline Studio headless runtime (2.3.0)

The source here is a portable, minimal subset of the MIT-licensed Cutline Studio project, retained with its original license and third-party notices. Upstream: https://github.com/ayoubahajji/cutline-studio

Only the original Node/Python headless engine and compiled first-party JavaScript modules needed by it are included. No native app, binaries, Whisper weights, user media, credentials, node_modules or personal projects. The parent AFIRCANO package supplies the npm dependencies; Python 3 and FFmpeg are installed separately by the user. Local Whisper is optional for automatic caption generation; supplied SRT/VTT captions work without it.

The original THIRD_PARTY.md describes upstream desktop releases; it does not mean those third-party binaries are included here.
