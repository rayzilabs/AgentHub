#!/usr/bin/env python3
"""台灣固定利率、到期一次還本債券的殖利率與百元價格換算、存續期間與利率情境。

公式照櫃買中心《櫃檯買賣債券殖利率與百元參考價格換算公式》：
  除息價格 P = Σ CFn ÷ (1 + Y/f)^(n − 1 + D'/D) − FV × C/f × (1 − D'/D)
  D：本期付息日到次期付息日的實際天數；D'：交割日到次期付息日的實際天數。
  百元價格四捨五入到小數第 4 位；依成交面額算時，除息價格與應計利息各自四捨五入到元。
只支援每年付息 1 次或 2 次、最後一期是完整期間的債券；畸零年期、分次還本、浮動利率、
可轉換公司債請改用櫃買中心的官方試算或券商報價。

求殖利率用二分法、存續期間與凸性的算法與自我檢查改作自
joselillotrax-cell/fixed-income-mcp（MIT License，Copyright (c) 2026 José Navarro）。
只用 Python 標準函式庫。
"""
from __future__ import annotations

import argparse
import calendar
import json
import math
import sys
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

SCENARIOS_BP = [-200, -100, -50, -25, 25, 50, 100, 200]
FORMULA = (
    '除息價格 = Σ 現金流量 ÷ (1 + 殖利率/f)^(n − 1 + D\'/D) − 面額 × 票面利率/f × (1 − D\'/D)；'
    'D = 本期付息日到次期付息日天數，D\' = 交割日到次期付息日天數（櫃買中心換算公式）'
)


class InputError(ValueError):
    pass


def half_up(x: float, places: int = 0) -> float:
    q = Decimal(1).scaleb(-places)
    # 先取 12 位有效數字去掉浮點誤差（100.18125 會存成 100.18124999…），再四捨五入
    v = Decimal(format(x, '.12g')).quantize(q, rounding=ROUND_HALF_UP)
    return int(v) if places == 0 else float(v)


def add_months(d: date, months: int) -> date:
    total = d.month - 1 + months
    y, m = d.year + total // 12, total % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


class Bond:
    def __init__(self, coupon_pct: float, maturity: date, settle: date, frequency: int = 1, issue: date | None = None):
        if frequency not in (1, 2):
            raise InputError('只支援每年付息 1 次或 2 次的債券；其他付息方式請用櫃買中心官方試算')
        if coupon_pct < 0:
            raise InputError('票面利率不能是負數')
        if settle >= maturity:
            raise InputError('交割日要早於到期日')
        step = 12 // frequency
        if issue is not None:
            if settle < issue:
                raise InputError('交割日不能早於發行日')
            months = (maturity.year - issue.year) * 12 + maturity.month - issue.month
            if months % step or add_months(issue, months) != maturity:
                raise InputError('發行日到到期日不是完整的付息期間（畸零年期），櫃買用另一條公式，請改用櫃買中心官方試算')
        self.c = coupon_pct / 100
        self.f = frequency
        self.maturity = maturity
        self.settle = settle
        # 付息日每期都從同一個基準日算，避免月底日期漂移；有發行日就以發行日為準
        # （8/31 發行、2/28 到期的半年付息債，付息日是 8/31，不是從 2/28 往回推的 8/28）
        if issue is not None:
            j = 0
            while add_months(issue, step * (j + 1)) <= settle:
                j += 1
            self.prev_coupon = add_months(issue, step * j)
            self.next_coupon = add_months(issue, step * (j + 1))
            self.periods_left = months // step - j
        else:
            k = 0
            while add_months(maturity, -step * (k + 1)) > settle:
                k += 1
            self.next_coupon = add_months(maturity, -step * k)
            self.prev_coupon = add_months(maturity, -step * (k + 1))
            self.periods_left = k + 1
        self.D = (self.next_coupon - self.prev_coupon).days
        self.Dp = (self.next_coupon - settle).days
        self.coupon_per_100 = 100 * self.c / self.f
        self.accrued_per_100 = self.coupon_per_100 * (1 - self.Dp / self.D)

    def flows(self):
        """(期數指數 n − 1 + D'/D, 每百元現金流量)"""
        for n in range(1, self.periods_left + 1):
            cf = self.coupon_per_100 + (100 if n == self.periods_left else 0)
            yield n - 1 + self.Dp / self.D, cf

    def dirty(self, y: float) -> float:
        r = y / self.f
        if r <= -1:
            raise InputError('殖利率太低，折現因子不成立')
        return sum(cf / (1 + r) ** t for t, cf in self.flows())

    def clean(self, y: float) -> float:
        return self.dirty(y) - self.accrued_per_100

    def solve_yield(self, clean_price: float) -> float:
        if clean_price <= 0:
            raise InputError('百元價要大於 0')
        target = clean_price + self.accrued_per_100
        lo, hi = -0.95, 10.0
        if self.dirty(lo) < target:
            raise InputError(f'百元價 {clean_price} 高於任何合理殖利率算得出的價格，請確認輸入')
        if self.dirty(hi) > target:
            raise InputError(f'百元價 {clean_price} 反算出的殖利率超過 1000%，請確認輸入（剩餘天數很短時，價格差一點殖利率就差很多）')
        for _ in range(200):
            mid = (lo + hi) / 2
            if self.dirty(mid) > target:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2


def checks(bond: Bond, y: float, clean: float) -> list[dict]:
    # 不用「票面利率 < 目前殖利率 < 到期殖利率」這類教科書順序：櫃買公式在期中交割、殖利率等於票面利率時
    # 會算出略低於 100 的價格，順序檢查會誤判
    try:
        back = bond.solve_yield(clean)
        back_ok, back_detail = abs(back - y) < 1e-7, f'用百元價 {clean:.6f} 反算殖利率 {back:.6%}，輸入 {y:.6%}'
    except InputError as e:
        back_ok, back_detail = False, str(e)
    out = [{'name': '反算殖利率一致', 'passed': back_ok, 'detail': back_detail}]
    out.append({'name': '應計利息不為負', 'passed': bond.accrued_per_100 >= 0,
                'detail': f'每百元應計利息 {bond.accrued_per_100:.6f}'})
    undiscounted = sum(cf for _, cf in bond.flows())
    dirty = clean + bond.accrued_per_100
    out.append({'name': '價格不超過未折現現金流量', 'passed': dirty <= undiscounted or y < 0,
                'detail': f'含息價 {dirty:.4f}，剩餘現金流量合計 {undiscounted:.4f}'})
    return out


def quote(bond: Bond, y: float, face: float | None) -> dict:
    clean = bond.clean(y)
    clean_price = half_up(clean, 4)
    cks = checks(bond, y, clean)
    r = {
        'coupon_rate_pct': round(bond.c * 100, 6),
        'yield_pct': half_up(y * 100, 4),
        'clean_price': clean_price,
        'accrued_per_100': round(bond.accrued_per_100, 6),
        'dirty_price': round(clean + bond.accrued_per_100, 6),
        'current_yield_pct': round(bond.c * 100 / clean * 100, 4),
        'settle': bond.settle.isoformat(),
        'previous_coupon': bond.prev_coupon.isoformat(),
        'next_coupon': bond.next_coupon.isoformat(),
        'maturity': bond.maturity.isoformat(),
        'coupons_left': bond.periods_left,
        'frequency': bond.f,
        'days': {'accrued': bond.D - bond.Dp, 'to_next_coupon': bond.Dp, 'in_period': bond.D},
        'formula': FORMULA,
        'checks': cks,
        'checks_passed': all(c['passed'] for c in cks),
    }
    if face is not None:
        clean_amount = half_up(clean * face / 100)
        accrued_amount = half_up(bond.accrued_per_100 * face / 100)
        r.update(face=face, clean_amount=clean_amount, accrued_amount=accrued_amount,
                 settlement_amount=clean_amount + accrued_amount)
    return r


def risk(bond: Bond, y: float, shocks: list[float]) -> dict:
    f, r = bond.f, y / bond.f
    dirty = bond.dirty(y)
    macaulay = sum(t / f * cf / (1 + r) ** t for t, cf in bond.flows()) / dirty
    modified = macaulay / (1 + r)
    convexity = sum((t / f) * (t / f + 1 / f) * cf / (1 + r) ** (t + 2) for t, cf in bond.flows()) / dirty
    h = 0.0001
    effective = (bond.dirty(y - h) - bond.dirty(y + h)) / (2 * dirty * h)
    accrued = bond.accrued_per_100
    clean = dirty - accrued
    scenarios = []
    for bp in shocks:
        d = bp / 10000
        exact = bond.dirty(y + d)
        first = dirty * (1 - modified * d)
        second = dirty * (1 - modified * d + 0.5 * convexity * d * d)
        scenarios.append({
            'shock_bp': bp,
            'new_yield_pct': round((y + d) * 100, 4),
            'exact_price': round(exact - accrued, 4),
            'duration_only_price': round(first - accrued, 4),
            'duration_convexity_price': round(second - accrued, 4),
            'exact_change_pct': round((exact / dirty - 1) * 100, 4),
        })
    cks = checks(bond, y, clean) + [
        {'name': '解析與數值存續期間一致', 'passed': abs(modified - effective) < 0.001,
         'detail': f'修正存續期間 {modified:.6f} 對數值存續期間 {effective:.6f}'},
        {'name': '凸性為正', 'passed': convexity > 0, 'detail': f'凸性 {convexity:.4f}'},
    ]
    return {
        'yield_pct': half_up(y * 100, 4),
        'clean_price': half_up(clean, 4),
        'dirty_price': round(dirty, 6),
        'macaulay_duration': round(macaulay, 6),
        'modified_duration': round(modified, 6),
        'effective_duration': round(effective, 6),
        'dv01_per_100': round(modified * dirty * 0.0001, 8),
        'convexity': round(convexity, 4),
        'notes': [
            '麥考利存續期間 = 修正存續期間 × (1 + 殖利率/每年付息次數)',
            'DV01 = 殖利率變動 1bp 時，每百元含息價格的變動',
            '情境價格是除息百元價；完整重算是用新殖利率重新折現每一筆現金流量',
        ],
        'scenarios': scenarios,
        'checks': cks,
        'checks_passed': all(c['passed'] for c in cks),
    }


def parse_date(s: str) -> date:
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise InputError(f'日期格式要是 YYYY-MM-DD：{s}')


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description='台灣債券殖利率與百元價格換算（櫃買中心公式）')
    p.add_argument('command', choices=['price', 'yield', 'risk'], help='price：殖利率→百元價；yield：百元價→殖利率；risk：存續期間與利率情境')
    p.add_argument('--coupon', type=float, required=True, help='票面利率（%），例如 1.875')
    p.add_argument('--maturity', required=True, help='到期日 YYYY-MM-DD')
    p.add_argument('--settle', required=True, help='交割日 YYYY-MM-DD（櫃買等殖成交系統是成交日後第 2 個營業日）')
    p.add_argument('--issue', help='發行日 YYYY-MM-DD（選填，用來檢查是不是畸零年期）')
    p.add_argument('--frequency', type=int, default=1, help='每年付息次數，台灣公債與多數公司債是 1')
    p.add_argument('--yield', dest='yld', type=float, help='殖利率（%）')
    p.add_argument('--price', type=float, help='除息百元價')
    p.add_argument('--face', type=float, help='成交面額（元），給了才算金額')
    p.add_argument('--shocks', help='情境（bp，逗號分隔），預設 -200,-100,-50,-25,25,50,100,200')
    p.add_argument('--json', action='store_true', help='輸出 JSON')
    a = p.parse_args(argv)
    try:
        for name, v in [('票面利率', a.coupon), ('殖利率', a.yld), ('百元價', a.price), ('面額', a.face)]:
            if v is not None and not math.isfinite(v):
                raise InputError(f'{name}要是一般數字：{v}')
        if a.face is not None and a.face <= 0:
            raise InputError('面額要大於 0')
        bond = Bond(a.coupon, parse_date(a.maturity), parse_date(a.settle), a.frequency,
                    parse_date(a.issue) if a.issue else None)
        if a.command == 'yield':
            if a.price is None:
                raise InputError('由百元價求殖利率要給 --price')
            y = bond.solve_yield(a.price)
        else:
            if a.yld is None:
                raise InputError('要給 --yield（%）')
            y = a.yld / 100
        if a.command == 'risk':
            try:
                shocks = [float(s) for s in a.shocks.split(',')] if a.shocks else SCENARIOS_BP
            except ValueError:
                raise InputError(f'情境要是逗號分隔的數字（bp），例如 -100,100：{a.shocks}')
            if not all(math.isfinite(x) for x in shocks):
                raise InputError(f'情境要是一般數字：{a.shocks}')
            result = risk(bond, y, shocks)
        else:
            result = quote(bond, y, a.face)
    except InputError as e:
        print(f'錯誤：{e}', file=sys.stderr)
        return 2
    if a.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        for k, v in result.items():
            print(f'{k}: {v}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
