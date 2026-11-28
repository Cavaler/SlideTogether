"""Shift or scale timestamps in enhanced LRC files."""

import argparse
import re
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path


TIMESTAMP_RE = re.compile(
    r"(?P<open>[<\[])(?P<minutes>\d+):(?P<seconds>\d{2})"
    r"(?P<fraction>\.\d+)?(?P<close>[>\]])"
)
CLI_TIMESTAMP_RE = re.compile(r"(?P<minutes>\d+):(?P<seconds>\d{2})(?:\.(?P<fraction>\d+))?")


def parse_timestamp(value: str) -> Decimal:
    """Parse an mm:ss[.fraction] timestamp into seconds."""
    match = CLI_TIMESTAMP_RE.fullmatch(value)
    if match is None or int(match["seconds"]) >= 60:
        raise ValueError(f"invalid timestamp {value!r}; expected mm:ss[.fraction]")

    return (
        Decimal(int(match["minutes"]) * 60 + int(match["seconds"]))
        + Decimal(match["fraction"] or "0").scaleb(-len(match["fraction"] or ""))
    )


def format_timestamp(seconds: Decimal, precision: int) -> str:
    """Format non-negative seconds as an LRC mm:ss timestamp."""
    if seconds < 0:
        raise ValueError("operation would produce a negative timestamp")

    unit = Decimal(1).scaleb(-precision)
    rounded = seconds.quantize(unit, rounding=ROUND_HALF_UP)
    units_per_second = 10**precision
    total_units = int(rounded * units_per_second)
    units_per_minute = 60 * units_per_second
    minutes, remainder = divmod(total_units, units_per_minute)
    whole_seconds, fractional_units = divmod(remainder, units_per_second)
    fraction = f".{fractional_units:0{precision}d}" if precision else ""
    return f"{minutes:02d}:{whole_seconds:02d}{fraction}"


def transform_lrc(
    text: str,
    operation: str,
    amount: Decimal,
    start: Decimal | None = None,
    end: Decimal | None = None,
) -> str:
    """Transform timestamp tags while leaving all other file contents intact."""
    if operation not in {"shift", "duration"}:
        raise ValueError(f"unsupported operation {operation!r}")
    if start is not None and end is not None and start > end:
        raise ValueError("start position must not be after end position")
    if operation == "duration" and amount <= 0:
        raise ValueError("duration factor must be greater than zero")

    timestamps: list[Decimal] = []
    for match in TIMESTAMP_RE.finditer(text):
        if (match["open"], match["close"]) in {("<", ">"), ("[", "]")}:
            timestamps.append(parse_timestamp(
                f'{match["minutes"]}:{match["seconds"]}{match["fraction"] or ""}'
            ))

    range_start = start if start is not None else (
        min(timestamps) if timestamps else Decimal(0)
    )

    def replace(match: re.Match[str]) -> str:
        opening, closing = match["open"], match["close"]
        if (opening, closing) not in {("<", ">"), ("[", "]")}:
            return match[0]

        original = parse_timestamp(
            f'{match["minutes"]}:{match["seconds"]}{match["fraction"] or ""}'
        )
        if operation == "shift":
            if start is not None and original < start:
                return match[0]
            if end is not None and original > end:
                return match[0]
            updated = original + amount
        elif original < range_start:
            updated = original
        elif end is not None and original > end:
            updated = original + (end - range_start) * (amount - 1)
        else:
            updated = range_start + (original - range_start) * amount

        precision = len((match["fraction"] or "")[1:])
        formatted = format_timestamp(updated, precision)
        return f"{opening}{formatted}{closing}"

    return TIMESTAMP_RE.sub(replace, text)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Shift or scale timestamps in an enhanced LRC file."
    )
    parser.add_argument("input", type=Path, help="input LRC file")
    parser.add_argument("output", type=Path, help="output LRC file")
    subparsers = parser.add_subparsers(dest="operation", required=True)

    shift_parser = subparsers.add_parser("shift", help="add an offset, in seconds")
    shift_parser.add_argument("--by", required=True, type=Decimal, metavar="SECONDS")

    duration_parser = subparsers.add_parser(
        "duration", help="expand or compress intervals using a scale factor"
    )
    duration_parser.add_argument("--factor", required=True, type=Decimal)

    for operation_parser in (shift_parser, duration_parser):
        operation_parser.add_argument(
            "--start", type=parse_timestamp, help="first affected position (mm:ss[.fraction])"
        )
        operation_parser.add_argument(
            "--end", type=parse_timestamp, help="last affected position (mm:ss[.fraction])"
        )

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    amount = args.by if args.operation == "shift" else args.factor

    try:
        with args.input.open("r", encoding="utf-8", newline="") as input_file:
            content = input_file.read()
        transformed = transform_lrc(
            content, args.operation, amount, start=args.start, end=args.end
        )
        with args.output.open("w", encoding="utf-8", newline="") as output_file:
            output_file.write(transformed)
    except (OSError, InvalidOperation, ValueError) as error:
        parser.error(str(error))

    return 0


if __name__ == "__main__":
    sys.exit(main())
