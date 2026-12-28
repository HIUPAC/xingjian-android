"""Build EXIF test inputs in an EMPTY folder. Never touches a device or real album.

Run on a development machine with Python 3.10+ and Pillow 11+.
Only the four existing illustrations in the app are used. Coordinates below
are public city-centre test points, not places depicted by the illustrations.
"""
from argparse import ArgumentParser
from datetime import datetime, timedelta
from pathlib import Path
from random import Random
from shutil import copyfile
from PIL import Image, TiffImagePlugin

assets = Path(__file__).resolve().parents[1] / 'app/src/main/assets'
rat = TiffImagePlugin.IFDRational


def dms(value):
    fraction = abs(round(value * 1_000_000))
    degrees, minutes = divmod(fraction, 1_000_000)
    minutes, seconds = divmod(minutes * 60, 1_000_000)
    return rat(degrees), rat(minutes), rat(seconds * 60, 1_000_000)


def photo(out, name, src, xy, when='', *, speed=0, rotation=1, quality=91):
    fields = Image.Exif()
    fields[274] = rotation
    if when:
        fields[0x8769] = {0x9003: when}
    if xy:
        x, y = xy
        gps = {1: 'N' if y >= 0 else 'S', 2: dms(y),
               3: 'E' if x >= 0 else 'W', 4: dms(x)}
        if speed:
            gps.update({12: 'K', 13: rat(speed)})
        fields[0x8825] = gps
    with Image.open(assets / (src + '.png')) as image:
        image.convert('RGB').save(out / (name + '.jpg'), quality=quality, exif=fields)


def distinct(out, days):
    """CPU/IO exercise, not a scene-accuracy test. Ten distinct patterns per day."""
    rng = Random(630)
    for n in range(days * 10):
        start = datetime(2023, 1, 1, 9) + timedelta(days=n // 10, minutes=n % 10 * 8)
        fields = Image.Exif()
        fields[0x8769] = {0x9003: start.strftime('%Y:%m:%d %H:%M:%S')}
        fields[0x8825] = {1: 'N', 2: dms(32.0617), 3: 'E', 4: dms(118.7778)}
        # Completely synthetic pixel buffers, no album or illustrations are read.
        pixels = rng.randbytes(96 * 72 * 3)
        with Image.frombytes('RGB', (96, 72), pixels) as grid:
            with grid.resize((1920, 1440), Image.Resampling.BILINEAR) as image:
                image.save(out / f'unique-{n:04d}.jpg', quality=90, exif=fields)
    print(f'{days * 10} distinct synthetic JPEGs for an isolated test device.')


def build(out, repeat, distinct_days):
    out.mkdir(exist_ok=True, parents=True)
    if any(out.iterdir()):
        raise SystemExit('Use a new empty output directory.')
    if distinct_days:
        return distinct(out, distinct_days)
    nanjing = (118.7778, 32.0617)
    suzhou = (120.5954, 31.3041)
    tokyo = (139.694, 35.6735)
    photo(out, '01-NJ', 'camp', nanjing, '2024:04:07 08:00:11')
    photo(out, '02-NJ', 'coast', nanjing, '2024:04:07 08:43:05')
    photo(out, '03-SZ', 'beacon', suzhou, '2024:04:08 15:48:55')
    photo(out, '04-SZ', 'postcards', (120.596, 31.3073), '2024:04:08 16:10:00')
    photo(out, '05-review', 'postcards', tokyo, '2025:12:31 23:58:17', rotation=6)
    photo(out, '06-hub', 'camp', (118.793, 31.9708), '2024:04:07 10:00:01')
    photo(out, '07-fast', 'coast', suzhou, '2024:04:08 19:01:00', speed=88)
    photo(out, '08-no-gps', 'beacon', None, '2024:04:07 08:58:03')
    photo(out, '09-no-time', 'camp', nanjing)
    photo(out, '10-recompressed', 'coast', nanjing, '2024:04:07 08:43:05', quality=90)
    copyfile(out / '04-SZ.jpg', out / '11-copy.jpg')
    for i in range(repeat):
        src = ('01-NJ', '08-no-gps', '09-no-time')[i % 3]
        copyfile(out / (src + '.jpg'), out / f'extra-{i:05}.jpg')
    print(f'{11 + repeat} local QA files in {out}. Do not import into a personal album.')


if __name__ == '__main__':
    cmd = ArgumentParser(description=__doc__)
    cmd.add_argument('out', type=Path)
    modes = cmd.add_mutually_exclusive_group()
    modes.add_argument('--distinct-days', type=int, default=0, choices=range(1, 61), metavar='DAYS',
                       help='1 to 60 days, 10 distinct JPEG buffers per day instead of the base cases')
    modes.add_argument('--repeat', type=int, default=0, choices=range(0, 1001), metavar='N')
    args = cmd.parse_args()
    build(args.out, args.repeat, args.distinct_days)
