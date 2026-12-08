import asyncio
import os
from typing import Any

import httpx
from asgiref.sync import sync_to_async
from django.core.management.base import BaseCommand, CommandError
from dotenv import load_dotenv

from arbitrage.services.dex_builders import SwapHop
from arbitrage.services.init_setup import prepare_simulation_params
from arbitrage.services.jito_bundle import evaluate_and_execute_route
from arbitrage.services.routes import find_three_hop_routes, find_two_hop_routes
from arbitrage.services.simulate_execute import simulate_arb_route


@sync_to_async
def _find_candidate_routes(limit: int) -> list[dict[str, Any]]:
    routes = find_two_hop_routes(limit=limit) + find_three_hop_routes(limit=limit)
    routes.sort(key=lambda route: route.get("difference", 0), reverse=True)
    return routes[:limit]


def _route_swap_hops(route: dict[str, Any]) -> list[SwapHop]:
    swap_hops = route.get("swap_hops")
    if not isinstance(swap_hops, list) or not swap_hops:
        raise CommandError(
            "Route data is missing a non-empty 'swap_hops' list. "
            "Update the route finder to provide quoted amounts and DEX pool_accounts."
        )
    if not all(isinstance(hop, SwapHop) for hop in swap_hops):
        raise CommandError(
            "Each route's 'swap_hops' value must contain dex_builders.SwapHop objects."
        )
    return swap_hops


class Command(BaseCommand):
    help = "Continuously simulate routes; optionally submit profitable routes to Jito."

    def add_arguments(self, parser):
        parser.add_argument(
            "--once", action="store_true", help="Process one route scan."
        )
        parser.add_argument(
            "--live",
            action="store_true",
            help="Allow Jito submission (also requires BOT_ENABLE_LIVE_EXECUTION=true).",
        )
        parser.add_argument("--interval", type=float, default=20)
        parser.add_argument("--limit", type=int, default=10)
        parser.add_argument(
            "--min-net-profit-lamports",
            type=int,
            default=int(os.getenv("MIN_NET_PROFIT_LAMPORTS", "10000")),
        )
        parser.add_argument(
            "--tip-share-bps",
            type=int,
            default=int(os.getenv("JITO_TIP_SHARE_BPS", "4000")),
        )
        parser.add_argument(
            "--max-tip-lamports",
            type=int,
            default=int(os.getenv("JITO_MAX_TIP_LAMPORTS", "5000000")),
        )

    def handle(self, *args, **options):
        load_dotenv()
        rpc_url = os.getenv("SOLANA_RPC_URL", "").strip()
        private_key = os.getenv("BOT_PRIVATE_KEY_BASE58", "").strip()
        if not rpc_url:
            raise CommandError("SOLANA_RPC_URL must be set.")
        if not private_key:
            raise CommandError("BOT_PRIVATE_KEY_BASE58 must be set.")
        if options["interval"] <= 0 or options["limit"] <= 0:
            raise CommandError("--interval and --limit must be positive.")
        if options["min_net_profit_lamports"] < 0:
            raise CommandError("--min-net-profit-lamports cannot be negative.")
        if not 0 <= options["tip_share_bps"] <= 10_000:
            raise CommandError("--tip-share-bps must be between 0 and 10000.")
        if options["max_tip_lamports"] < 1_000:
            raise CommandError("--max-tip-lamports must be at least 1000.")

        live_enabled = options["live"]
        if live_enabled and os.getenv(
            "BOT_ENABLE_LIVE_EXECUTION", ""
        ).strip().lower() not in {"1", "true", "yes"}:
            raise CommandError(
                "Live execution requires BOT_ENABLE_LIVE_EXECUTION=true as well as --live."
            )

        alt_addresses = [
            address.strip()
            for address in os.getenv("BOT_ALT_ADDRESS", "").split(",")
            if address.strip()
        ]
        try:
            asyncio.run(
                self._run(
                    rpc_url=rpc_url,
                    private_key=private_key,
                    alt_addresses=alt_addresses,
                    once=options["once"],
                    interval=options["interval"],
                    limit=options["limit"],
                    live_enabled=live_enabled,
                    min_net_profit_lamports=options["min_net_profit_lamports"],
                    tip_share_bps=options["tip_share_bps"],
                    max_tip_lamports=options["max_tip_lamports"],
                )
            )
        except KeyboardInterrupt:
            self.stdout.write("Simulation bot stopped.")

    async def _run(
        self,
        *,
        rpc_url: str,
        private_key: str,
        alt_addresses: list[str],
        once: bool,
        interval: float,
        limit: int,
        live_enabled: bool,
        min_net_profit_lamports: int,
        tip_share_bps: int,
        max_tip_lamports: int,
    ) -> None:
        http_client = httpx.AsyncClient(timeout=2.5) if live_enabled else None
        try:
            while True:
                routes = await _find_candidate_routes(limit)
                if not routes:
                    self.stdout.write("No candidate routes found.")
                else:
                    for index, route in enumerate(routes, start=1):
                        swap_hops = _route_swap_hops(route)
                        params = await prepare_simulation_params(
                            rpc_url=rpc_url,
                            private_key_base58=private_key,
                            alt_addresses=alt_addresses,
                            swap_hops=swap_hops,
                            min_final_wsol_out=1,
                        )
                        try:
                            result = await simulate_arb_route(**params)
                            self.stdout.write(
                                f"Route {index}/{len(routes)}: "
                                f"gross_profit={result.get('gross_profit_lamports', 0)} "
                                f"lamports, units={result.get('units_consumed', 0)}"
                            )
                            if result.get("error"):
                                self.stderr.write(
                                    f"Simulation error: {result['error']}"
                                )
                                for log in result.get("logs", []):
                                    self.stderr.write(str(log))
                                continue

                            if not live_enabled or not result.get("profitable"):
                                continue

                            if http_client is None:
                                raise RuntimeError(
                                    "HTTP client is unavailable for live execution."
                                )
                            execution = await evaluate_and_execute_route(
                                rpc_client=params["client"],
                                http_client=http_client,
                                payer=params["payer"],
                                hops=swap_hops,
                                wsol_ata=params["wsol_ata"],
                                mint_to_ata=params["mint_to_ata"],
                                pre_trade_wsol_lamports=params["initial_wsol_lamports"],
                                lookup_tables=params["lookup_tables"],
                                min_net_profit_lamports=min_net_profit_lamports,
                                tip_share_bps=tip_share_bps,
                                max_tip_lamports=max_tip_lamports,
                                live_execution_enabled=True,
                            )
                            self.stdout.write(
                                f"Jito status={execution['status']}: "
                                f"{execution['reason']}"
                            )
                            if execution["status"] == "SUBMITTED":
                                break
                        finally:
                            await params["client"].close()

                if once:
                    return
                await asyncio.sleep(interval)
        finally:
            if http_client is not None:
                await http_client.aclose()
