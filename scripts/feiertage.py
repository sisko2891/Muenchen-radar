"""Feiertage und Brückentage in Bayern (München) – gemeinsame Rechnung der Auswertungen von Bädern und P+R."""
from datetime import date, timedelta
from functools import lru_cache


@lru_cache(maxsize=None)
def feiertage(y):
    """gesetzliche Feiertage in Bayern (München) – dieselbe Rechnung wie feiertageJahr() in js/app/termine.js"""
    a, b, c = y % 19, y // 100, y % 100
    d, e, f = b // 4, b % 4, (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    ostern = date(y, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)
    o = lambda n: (ostern + timedelta(days=n)).isoformat()
    t = lambda mm, dd: date(y, mm, dd).isoformat()
    return {t(1, 1): "Neujahr", t(1, 6): "Heilige Drei Könige", o(-2): "Karfreitag", o(1): "Ostermontag", t(5, 1): "Tag der Arbeit",
            o(39): "Christi Himmelfahrt", o(50): "Pfingstmontag", o(60): "Fronleichnam", t(8, 15): "Mariä Himmelfahrt",
            t(10, 3): "Tag der Deutschen Einheit", t(11, 1): "Allerheiligen", t(12, 25): "1. Weihnachtstag", t(12, 26): "2. Weihnachtstag"}


def feiertag(d):
    """Name des Feiertags oder None"""
    return feiertage(d.year).get(d.isoformat())


def brueckentag(d):
    """einzelner Werktag zwischen zwei freien Tagen – etwa der Freitag nach einem Feiertag am Donnerstag"""
    frei = lambda x: x.weekday() >= 5 or feiertag(x) is not None
    return not frei(d) and frei(d - timedelta(days=1)) and frei(d + timedelta(days=1))
