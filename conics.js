(function () {
  'use strict';

  // Node 自测桩：模拟全局 calc(id, 分类, 名称, 参数, 示例, fn)
  const mock = () => {
    const reg = {};
    const f = (id, cat, name, params, example, fn) => {
      reg[id] = fn;
      const args = example.split(',').slice(0, fn.length).map(Number);
      if (args.length !== fn.length || args.some(n => !isFinite(n))) {
        throw new Error(name + '：需要 ' + fn.length + ' 个逗号分隔的有限数字');
      }
      const out = fn.apply(null, args);
      console.log(id + ' => ' + out);
      return out;
    };
    f.reg = reg;
    return f;
  };
  const calc = typeof globalThis.calc === 'function' ? globalThis.calc : mock();

  const need = (ok, msg) => { if (!ok) throw new Error(msg); };
  const pair = (x, y) => x + ',' + y;

  // ===== 直线 =====
  calc('ag-line-slope', 'geo', '两点斜率', 'x1,y1,x2,y2', '1,2,4,8', (x1, y1, x2, y2) => {
    need(x1 !== x2, '两点横坐标相同，斜率不存在（垂直线）');
    return (y2 - y1) / (x2 - x1);
  });

  // 无定义域限制
  calc('ag-line-yint', 'geo', '点斜式求纵截距', 'k,x0,y0', '2,1,3', (k, x0, y0) => y0 - k * x0);

  calc('ag-line-general', 'geo', '两点式一般方程系数', 'x1,y1,x2,y2', '1,2,4,8', (x1, y1, x2, y2) => {
    need(x1 !== x2 || y1 !== y2, '两点重合，无法确定直线');
    return [y1 - y2, x2 - x1, x1 * y2 - x2 * y1].join(',');
  });

  calc('ag-line-xint', 'geo', '斜截式求横截距', 'k,b', '2,-4', (k, b) => {
    need(k !== 0, '斜率不能为 0（水平线无唯一横截距）');
    return -b / k;
  });

  calc('ag-line-perp', 'geo', '垂直斜率', 'k', '2', (k) => {
    need(k !== 0, '斜率不能为 0（垂直线斜率不存在）');
    return -1 / k;
  });

  calc('ag-line-intersect', 'geo', '两直线交点', 'k1,b1,k2,b2', '2,1,-1,4', (k1, b1, k2, b2) => {
    need(k1 !== k2, '两直线平行或重合，无唯一交点');
    const x = (b2 - b1) / (k1 - k2);
    return pair(x, k1 * x + b1);
  });

  // ===== 圆 =====
  calc('ag-circle-eq', 'geo', '圆标准式转一般式', 'h,k,r', '1,-2,3', (h, k, r) => {
    need(r > 0, '半径 r 必须大于 0');
    return [-2 * h, -2 * k, h * h + k * k - r * r].join(',');
  });

  calc('ag-circle-hkr', 'geo', '圆一般式求圆心半径', 'D,E,F', '-2,4,-4', (D, E, F) => {
    const r2 = D * D / 4 + E * E / 4 - F;
    need(r2 > 0, '方程不表示圆（半径平方必须大于 0）');
    return pair(-D / 2, -E / 2) + ',' + Math.sqrt(r2);
  });

  calc('ag-circle-3pts', 'geo', '三点外接圆', 'x1,y1,x2,y2,x3,y3', '0,0,4,0,0,3', (x1, y1, x2, y2, x3, y3) => {
    const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
    need(d !== 0, '三点共线，无法确定外接圆');
    const s1 = x1 * x1 + y1 * y1, s2 = x2 * x2 + y2 * y2, s3 = x3 * x3 + y3 * y3;
    const h = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d;
    const k = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d;
    return pair(h, k) + ',' + Math.sqrt((x1 - h) * (x1 - h) + (y1 - k) * (y1 - k));
  });

  calc('ag-circle-chord', 'geo', '圆的弦长', 'r,d', '5,3', (r, d) => {
    need(r > 0 && d >= 0 && d <= r, '要求 r>0 且 0≤弦心距 d≤r');
    return 2 * Math.sqrt(r * r - d * d);
  });

  calc('ag-circle-point', 'geo', '点与圆的位置关系', 'h,k,r,x,y', '0,0,5,3,4', (h, k, r, x, y) => {
    need(r > 0, '半径 r 必须大于 0');
    const s = (x - h) * (x - h) + (y - k) * (y - k) - r * r;
    return s < 0 ? '内' : s > 0 ? '外' : '上';
  });

  // ===== 抛物线 y²=2px (p>0) =====
  calc('ag-parabola-focus', 'geo', '抛物线焦点横坐标', 'p', '4', (p) => {
    need(p > 0, 'p 必须大于 0');
    return p / 2;
  });

  calc('ag-parabola-directrix', 'geo', '抛物线准线', 'p', '4', (p) => {
    need(p > 0, 'p 必须大于 0');
    return 'x=' + (-p / 2);
  });

  calc('ag-parabola-focal-chord', 'geo', '抛物线焦点弦长', 'p,k', '2,1', (p, k) => {
    need(p > 0 && k !== 0, 'p 必须大于 0，斜率 k 不能为 0');
    return 2 * p * (1 + k * k) / (k * k);
  });

  // ===== 椭圆 x²/a²+y²/b²=1 (a≥b>0) =====
  const ellipse = (a, b) => {
    need(a >= b && b > 0, '要求 a≥b>0');
    return Math.sqrt(a * a - b * b);
  };
  calc('ag-ellipse-c', 'geo', '椭圆半焦距', 'a,b', '5,3', ellipse);
  calc('ag-ellipse-e', 'geo', '椭圆离心率', 'a,b', '5,3', (a, b) => ellipse(a, b) / a);
  calc('ag-ellipse-latus', 'geo', '椭圆通径', 'a,b', '5,3', (a, b) => {
    ellipse(a, b);
    return 2 * b * b / a;
  });

  // ===== 双曲线 x²/a²-y²/b²=1 (a,b>0) =====
  const hyperbola = (a, b) => {
    need(a > 0 && b > 0, '要求 a>0 且 b>0');
    return Math.sqrt(a * a + b * b);
  };
  calc('ag-hyperbola-c', 'geo', '双曲线半焦距', 'a,b', '3,4', hyperbola);
  calc('ag-hyperbola-e', 'geo', '双曲线离心率', 'a,b', '3,4', (a, b) => hyperbola(a, b) / a);
  calc('ag-hyperbola-asymptote', 'geo', '双曲线渐近线斜率', 'a,b', '3,4', (a, b) => {
    hyperbola(a, b);
    return b / a;
  });

  // ===== 定义域校验自测（仅 Node 模拟 calc 时） =====
  if (calc.reg) {
    const bad = (id, argStr) => {
      let msg = null;
      try { calc.reg[id].apply(null, argStr.split(',').map(Number)); } catch (e) { msg = e.message; }
      if (!msg) throw new Error(id + ' 未按预期报错');
      console.log('OK ' + id + ' 拒绝非法输入: ' + msg);
    };
    bad('ag-line-slope', '1,2,1,4');
    bad('ag-line-general', '1,2,1,2');
    bad('ag-circle-hkr', '0,0,5');
    bad('ag-parabola-focal-chord', '2,0');
    bad('ag-ellipse-c', '3,5');
  }
})();
