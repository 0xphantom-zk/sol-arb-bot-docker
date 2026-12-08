# sol-arb-bot-django

# pools-service
python manage.py sync_pools

# service
python manage.py runserver

# Simulate routes in Docker
# Set SOLANA_RPC_URL in .env to your mainnet RPC provider URL. If unset, Compose
# uses the local Surfpool endpoint. The default quote input is 0.1 SOL.
# The quote service uses saved pool JSON plus current RPC state for Meteora DLMM,
# Orca Whirlpool, Raydium CLMM, and Raydium CPMM.
docker compose up -d --build
docker compose exec app python manage.py migrate
docker compose exec app python manage.py sync_pools
docker compose exec app python manage.py simulate_execute_bot --once

# Keep scanning routes
docker compose exec app python manage.py simulate_execute_bot

# Override the input size (lamports) or process fewer candidate routes
docker compose exec app python manage.py simulate_execute_bot --once --trade-size-lamports 100000000 --limit 5

# Live Jito submission requires BOTH an explicit --live flag and
# BOT_ENABLE_LIVE_EXECUTION=true in the environment.
docker compose exec app python manage.py simulate_execute_bot --live

# Read the latest raw provider payload for a pool
docker compose exec app python manage.py shell -c "from pools.models import LiquidityPool; print(LiquidityPool.objects.get(dex='ORCA', pool_address='<pool-address>').raw_json)"