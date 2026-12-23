"""Started by AI apps. Run connect.bat to add this program to the ones on your PC."""
import sys

from decal_ai import config, server

if __name__ == "__main__":
    config.load_env()
    server.serve(pictures="--no-pictures" not in sys.argv)
