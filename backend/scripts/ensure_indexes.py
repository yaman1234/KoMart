"""Ensure all MongoDB indexes defined on Beanie models are created.

Run manually or during CI/deploy so Vercel serverless cold starts can skip
33 sequential create_indexes round-trips.

Usage:
    cd backend
    python -m scripts.ensure_indexes
"""

import asyncio

from app.database import init_db


async def main() -> None:
    await init_db(sync_indexes=True)
    print("MongoDB indexes synchronized successfully.")


if __name__ == "__main__":
    asyncio.run(main())
