"""
The site config. Every address the site links to lives in site.config.json at the repository root,
so a fork changes one file.
"""
import json, os, sys
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
# SITE_OUT and SITE_CONFIG let a test build into another folder with another config.
OUT = Path(os.environ['SITE_OUT']) if os.environ.get('SITE_OUT') else ROOT / 'site'


def load_config():
    path = Path(os.environ['SITE_CONFIG']) if os.environ.get('SITE_CONFIG') else ROOT / 'site.config.json'
    if not path.exists():
        sys.exit('site.config.json is missing. Copy it from the repository and set siteUrl.')
    cfg = json.loads(path.read_text(encoding='utf-8'))
    if not str(cfg.get('siteUrl', '')).startswith('https://'):
        sys.exit('site.config.json: set siteUrl to the site address, starting with https://.')
    if not str(cfg.get('repoUrl', '')).startswith('https://'):
        sys.exit('site.config.json: set repoUrl to the GitHub repository address.')
    for key in ('siteUrl', 'repoUrl', 'demoUrl', 'shopUrl', 'contactEndpoint'):
        cfg[key] = str(cfg.get(key, '')).rstrip('/')
    cfg['shopLive'] = bool(cfg.get('shopLive'))
    cfg['analytics'] = cfg.get('analytics') or {}
    return cfg


CONFIG = load_config()
SITE_URL = CONFIG['siteUrl']
REPO_URL = CONFIG['repoUrl']
DEMO_URL = CONFIG['demoUrl']
SHOP_URL = CONFIG['shopUrl']
# The installer card shows only when the shop is live. Set shopLive once the shop's buy page works,
# and uncomment the installer paragraph in README.md.
SHOP_LIVE = CONFIG['shopLive']
CONTACT_ENDPOINT = CONFIG['contactEndpoint']
# Cloudflare Turnstile site key for the setup form. Empty: no widget, and the form sends no token.
TURNSTILE_SITE_KEY = str(CONFIG.get('turnstileSiteKey', '')).strip()
# The Financy partner link. Help pages use it as {{financy}}, and md.py marks it rel="sponsored".
FINANCY_URL = CONFIG.get('financyUrl', '')
ANALYTICS = CONFIG['analytics']

REPO = REPO_URL
DEPLOY = f'{REPO_URL}/blob/main/docs/deploy.md'
SETUP = f'{REPO_URL}/blob/main/docs/setup.md'
LICENSE = f'{REPO_URL}/blob/main/LICENSE'
ITA_REGISTRY = 'https://www.gov.il/he/service/itc-software-registry-for-computerized-accounting-systems'
ITA_REG = 'https://www.gov.il/he/service/registration-software-designed-managing-computerized-accounting-system'
CLONE = f'git clone {REPO_URL}.git'
# The version shown on the site comes from package.json, so a release bump updates it.
VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
# The version and certificate registered with the Tax Authority, from wrangler.toml [vars]. A release
# can be newer than the registered version (1.8.2 changes contracts only), so the site names both.
_WR = (ROOT / 'wrangler.toml').read_text(encoding='utf-8')
ITA_VERSION = re.search(r'^SOFTWARE_VERSION = "([^"]+)"', _WR, re.M).group(1)
ITA_CERT = re.search(r'^SOFTWARE_REGISTRATION_NUMBER = "([^"]*)"', _WR, re.M).group(1)

# R62: every price on the site comes from site.config.json "prices", in shekels, paid once.
# Text modules write __P_INSTALLER__, __P_INSTALLER_WAS__, __P_SETUP__ and __P_SETUP_WAS__, and
# with_prices() fills them where a page or an OG card is written.
_P = CONFIG.get('prices') or {}
for _k in ('installer', 'installerRegular', 'setup', 'setupRegular'):
    if not isinstance(_P.get(_k), int):
        raise SystemExit(f'site.config.json: prices.{_k} must be a whole number of shekels.')
PRICE_TOKENS = {
    '__P_INSTALLER_WAS__': f"{_P['installerRegular']:,}",
    '__P_INSTALLER__': f"{_P['installer']:,}",
    '__P_SETUP_WAS__': f"{_P['setupRegular']:,}",
    '__P_SETUP__': f"{_P['setup']:,}",
}
PRICES = _P


def with_prices(text):
    for token, value in PRICE_TOKENS.items():
        text = text.replace(token, value)
    return text
