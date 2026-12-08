from unittest.mock import patch

from django.test import SimpleTestCase, TestCase

from pools.fetchers.meteora import MeteoraFetcher
from pools.fetchers.orca import OrcaFetcher
from pools.fetchers.raydium import RaydiumFetcher
from pools.models import LiquidityPool


class RawPoolPayloadFetcherTests(SimpleTestCase):
    def assert_fetcher_preserves_raw_payload(self, fetcher_class, payload, response):
        fetcher = fetcher_class()
        self.addCleanup(fetcher.close)
        with patch.object(fetcher, "get_json", return_value=response):
            pools = fetcher.fetch_pools()

        self.assertEqual(len(pools), 1)
        self.assertEqual(pools[0]["raw_json"], payload)

    def test_meteora_fetcher_preserves_pool_json(self):
        payload = {
            "address": "meteora-pool",
            "token_x": {"symbol": "SOL", "address": "sol-mint"},
            "token_y": {"symbol": "USDC", "address": "usdc-mint"},
            "pool_config": {"base_fee_pct": 0.25, "dynamic_fee_pct": 0},
            "volume": {"24h": 6000},
            "tvl": 10_000,
            "current_price": 100,
        }
        self.assert_fetcher_preserves_raw_payload(
            MeteoraFetcher,
            payload,
            {"data": [payload]},
        )

    def test_orca_fetcher_preserves_pool_json(self):
        payload = {
            "address": "orca-pool",
            "tokenA": {"symbol": "SOL", "address": "sol-mint"},
            "tokenB": {"symbol": "USDC", "address": "usdc-mint"},
            "stats": {"24h": {"volume": 6000}},
            "tvlUsdc": 10_000,
            "price": 100,
            "feeRate": 100,
        }
        self.assert_fetcher_preserves_raw_payload(
            OrcaFetcher,
            payload,
            {"data": [payload]},
        )

    def test_raydium_fetcher_preserves_pool_json(self):
        payload = {
            "id": "raydium-pool",
            "mintA": {"symbol": "SOL", "address": "sol-mint"},
            "mintB": {"symbol": "USDC", "address": "usdc-mint"},
            "day": {"volume": 6000},
            "tvl": 10_000,
            "price": 100,
            "feeRate": 0.0025,
        }
        self.assert_fetcher_preserves_raw_payload(
            RaydiumFetcher,
            payload,
            {"success": True, "data": {"data": [payload]}},
        )


class LiquidityPoolRawJsonTests(TestCase):
    def test_raw_json_is_persisted_and_loaded(self):
        raw_json = {
            "address": "pool-address",
            "tokenA": {"symbol": "SOL"},
            "provider_metadata": [1, {"enabled": True}],
        }
        LiquidityPool.objects.create(
            dex="ORCA",
            pool_address="pool-address",
            pair_name="SOL/USDC",
            token_a_mint="sol-mint",
            token_b_mint="usdc-mint",
            raw_json=raw_json,
        )

        loaded_pool = LiquidityPool.objects.get(
            dex="ORCA",
            pool_address="pool-address",
        )

        self.assertEqual(loaded_pool.raw_json, raw_json)
