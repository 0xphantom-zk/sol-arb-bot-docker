import base64
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from django.test import SimpleTestCase
from solders.hash import Hash
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.pubkey import Pubkey
from spl.token.constants import WRAPPED_SOL_MINT

from arbitrage.services.dex_builders import SwapHop
from arbitrage.services.init_setup import ALT_META_SIZE, parse_lookup_table
from arbitrage.services.routes import quote_route
from arbitrage.services.simulate_execute import simulate_arb_route
from arbitrage.management.commands.simulate_execute_bot import _route_swap_hops
from django.core.management.base import CommandError


def _orca_pool_accounts():
    return {
        "a_to_b": True,
        "token_vault_a": Pubkey.new_unique(),
        "token_vault_b": Pubkey.new_unique(),
        "tick_array_0": Pubkey.new_unique(),
        "tick_array_1": Pubkey.new_unique(),
        "tick_array_2": Pubkey.new_unique(),
        "oracle": Pubkey.new_unique(),
    }


class SimulateArbitrageRouteTests(SimpleTestCase):
    async def test_returns_simulated_wsol_balance_delta(self):
        payer = Keypair()
        wsol_ata = Pubkey.new_unique()
        initial_wsol_lamports = 100
        final_wsol_lamports = 125

        account_data = bytearray(72)
        account_data[64:72] = final_wsol_lamports.to_bytes(8, "little")
        simulated_account = SimpleNamespace(
            data=(base64.b64encode(account_data).decode("ascii"), "base64")
        )
        simulated_response = SimpleNamespace(
            value=SimpleNamespace(
                err=None,
                accounts=[simulated_account],
                units_consumed=250,
                logs=["simulation complete"],
            )
        )
        client = SimpleNamespace(
            get_latest_blockhash=AsyncMock(
                return_value=SimpleNamespace(
                    value=SimpleNamespace(blockhash=Hash.default())
                )
            ),
            simulate_transaction=AsyncMock(return_value=simulated_response),
        )
        instruction = Instruction(
            Pubkey.new_unique(),
            b"",
            [AccountMeta(payer.pubkey(), is_signer=True, is_writable=True)],
        )
        result = await simulate_arb_route(
            client=client,
            payer=payer,
            wsol_ata=wsol_ata,
            instructions=[instruction],
            lookup_tables=[],
            initial_wsol_lamports=initial_wsol_lamports,
            mint_to_ata={WRAPPED_SOL_MINT: wsol_ata},
        )

        self.assertTrue(result["profitable"])
        self.assertEqual(result["gross_profit_lamports"], 25)
        self.assertEqual(result["units_consumed"], 250)
        client.simulate_transaction.assert_awaited_once()

    async def test_rejects_empty_routes_before_rpc_calls(self):
        client = SimpleNamespace()

        with self.assertRaisesRegex(ValueError, "At least one route instruction"):
            await simulate_arb_route(
                client=client,
                payer=Keypair(),
                wsol_ata=Pubkey.new_unique(),
                instructions=[],
                lookup_tables=[],
                initial_wsol_lamports=0,
            )


class LookupTableParserTests(SimpleTestCase):
    def test_parses_lookup_table_addresses(self):
        table_key = Pubkey.new_unique()
        address = Pubkey.new_unique()
        table = parse_lookup_table(table_key, bytes(ALT_META_SIZE) + bytes(address))

        self.assertEqual(table.key, table_key)
        self.assertEqual(table.addresses[0], address)

    def test_rejects_partial_lookup_table_address(self):
        with self.assertRaisesRegex(ValueError, "partial address"):
            parse_lookup_table(Pubkey.new_unique(), bytes(ALT_META_SIZE + 1))


class RouteCommandInputTests(SimpleTestCase):
    def test_requires_swap_hops_in_route_data(self):
        with self.assertRaisesRegex(CommandError, "swap_hops"):
            _route_swap_hops({"hops": 2})

    def test_accepts_swap_hops_in_route_data(self):
        hop = SwapHop(
            dex="orca",
            pool_address=Pubkey.new_unique(),
            mint_in=WRAPPED_SOL_MINT,
            mint_out=Pubkey.new_unique(),
            quoted_amount_in=10,
            quoted_amount_out=9,
            pool_accounts=_orca_pool_accounts(),
        )

        self.assertEqual(_route_swap_hops({"swap_hops": [hop]}), [hop])


class RouteQuoteTests(SimpleTestCase):
    async def test_quotes_hops_sequentially_and_builds_swap_hops(self):
        middle_mint = Pubkey.new_unique()
        first_pool = SimpleNamespace(
            dex="ORCA",
            pool_address=str(Pubkey.new_unique()),
            token_a_mint=str(WRAPPED_SOL_MINT),
            token_b_mint=str(middle_mint),
            raw_json={},
        )
        second_pool = SimpleNamespace(
            dex="RAYDIUM",
            pool_address=str(Pubkey.new_unique()),
            token_a_mint=str(middle_mint),
            token_b_mint=str(WRAPPED_SOL_MINT),
            raw_json={"pooltype": ["Cpmm"]},
        )
        requests = []

        async def handler(request):
            payload = json.loads(request.content)
            requests.append(payload)
            amount_out = "90" if payload["dex"] == "orca" else "120"
            return httpx.Response(
                200,
                json={
                    "amount_out": amount_out,
                    "pool_accounts": {
                        "tick_array_0": str(Pubkey.new_unique()),
                        "a_to_b": True,
                    },
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        try:
            route = await quote_route(
                {
                    "start_mint": str(WRAPPED_SOL_MINT),
                    "end_mint": str(WRAPPED_SOL_MINT),
                    "pools": [first_pool, second_pool],
                },
                http_client=client,
                quote_service_url="http://quote:8090",
                trade_size_lamports=100,
            )
        finally:
            await client.aclose()

        self.assertEqual([request["amount_in"] for request in requests], ["100", "90"])
        self.assertEqual(
            [request["dex"] for request in requests],
            ["orca", "raydium_cpmm"],
        )
        self.assertEqual([hop.quoted_amount_in for hop in route["swap_hops"]], [100, 90])
        self.assertEqual([hop.quoted_amount_out for hop in route["swap_hops"]], [90, 120])
        self.assertIsInstance(route["swap_hops"][0].pool_accounts["tick_array_0"], Pubkey)
        self.assertIs(route["swap_hops"][0].pool_accounts["a_to_b"], True)
        self.assertEqual(route["difference"], 20)
