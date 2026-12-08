# sol-arb-bot-django

# pools-service
python manage.py sync_pools

# service
python manage.py runserver

# Simulate routes in Docker
docker compose up -d
docker compose exec app python manage.py simulate_execute_bot --once

# Keep scanning routes
docker compose exec app python manage.py simulate_execute_bot

# Live Jito submission requires BOTH an explicit --live flag and
# BOT_ENABLE_LIVE_EXECUTION=true in the environment.
docker compose exec app python manage.py simulate_execute_bot --live