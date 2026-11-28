import unittest
from decimal import Decimal

from lrc_tool import parse_timestamp, transform_lrc


class LrcToolTests(unittest.TestCase):
    def test_shift_preserves_text_and_supports_both_tag_styles(self) -> None:
        source = "[00:01.00]one <00:02.50>two\r\n"

        result = transform_lrc(source, "shift", Decimal("1.25"))

        self.assertEqual(result, "[00:02.25]one <00:03.75>two\r\n")

    def test_shift_only_changes_timestamps_inclusive_of_range(self) -> None:
        source = "<00:01.00>a <00:02.00>b <00:03.00>c"

        result = transform_lrc(
            source, "shift", Decimal("-0.5"), start=Decimal(2), end=Decimal(3)
        )

        self.assertEqual(result, "<00:01.00>a <00:01.50>b <00:02.50>c")

    def test_duration_scales_timestamps_relative_to_range_start(self) -> None:
        source = "<00:01.00>a <00:02.00>b <00:03.00>c <00:04.00>d"

        result = transform_lrc(
            source, "duration", Decimal("1.5"), start=Decimal(1), end=Decimal(3)
        )

        self.assertEqual(result, "<00:01.00>a <00:02.50>b <00:04.00>c <00:05.00>d")

    def test_rejects_invalid_timestamp_and_non_positive_factor(self) -> None:
        with self.assertRaises(ValueError):
            parse_timestamp("00:60")
        with self.assertRaises(ValueError):
            transform_lrc("<00:01.00>x", "duration", Decimal(0))


if __name__ == "__main__":
    unittest.main()
