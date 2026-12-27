/* training.js — 20 个深度学习训练与推理计算工具（train-*）
 * 经典脚本 IIFE；依赖全局 calc(id, cat, name, desc, sample, fn)。
 * 输入按 calc 约定用逗号分隔；覆盖卷积/池化、注意力、参数量、显存、学习率与批次调度。
 */
(function (root) {
  'use strict';
  if (typeof root.calc !== 'function') throw Error('缺少全局 calc 函数，无法注册 train-* 工具');
  var calc = root.calc;

  function fail(m) { throw Error(m); }
  function pi(v, n) { if (!Number.isSafeInteger(v) || v <= 0) fail(n + ' 必须为正整数'); return v; }
  function ni(v, n) { if (!Number.isSafeInteger(v) || v < 0) fail(n + ' 必须为非负整数'); return v; }
  function pos(v, n) { if (!(v > 0)) fail(n + ' 必须大于 0'); return v; }
  function nneg(v, n) { if (!(v >= 0)) fail(n + ' 不能为负'); return v; }
  function out(v, n) { if (!Number.isSafeInteger(v) || v < 0) fail(n + ' 超出可表示范围'); return v; }
  function fmt(v) { return +(+v).toPrecision(12); }

  function convOut(s, k, st, p, d) {
    pi(s, '输入边长'); pi(k, '卷积核边长'); pi(st, '步长'); ni(p, '填充'); pi(d, '空洞率');
    var o = Math.floor((s + 2 * p - d * (k - 1) - 1) / st) + 1;
    if (o <= 0) fail('输出尺寸不为正，请减小卷积核或调整填充');
    return out(o, '输出边长');
  }

  /* ---------- 卷积与池化 ---------- */
  calc('train-conv-out', 'ml', '卷积输出边长', '像素，向下取整 · 输入边长（正整数）,卷积核边长（正整数）,步长（正整数）,填充（非负整数）,空洞率（正整数）', '224,7,2,3,1',
    (s, k, st, p, d) => convOut(s, k, st, p, d) + ' px');

  calc('train-conv-macs', 'ml', '卷积乘加量', '次 MACs（单样本，不含偏置） · 输出高（正整数）,输出宽（正整数）,输入通道（正整数）,输出通道（正整数）,卷积核边长（正整数）', '56,56,64,64,3',
    (h, w, ci, co, k) => {
      pi(h, '输出高'); pi(w, '输出宽'); pi(ci, '输入通道'); pi(co, '输出通道'); pi(k, '卷积核边长');
      return out(h * w * ci * co * k * k, '卷积乘加量') + ' MACs';
    });

  calc('train-pool-out', 'ml', '池化输出边长', '像素，向下取整 · 输入边长（正整数）,池化核边长（正整数）,步长（正整数）,填充（非负整数）', '224,2,2,0',
    (s, k, st, p) => {
      pi(s, '输入边长'); pi(k, '池化核边长'); pi(st, '步长'); ni(p, '填充');
      var o = Math.floor((s + 2 * p - k) / st) + 1;
      if (o <= 0) fail('输出尺寸不为正，请减小池化核或调整填充');
      return out(o, '输出边长') + ' px';
    });

  calc('train-deconv-out', 'ml', '转置卷积输出边长', '像素 · 输入边长（正整数）,卷积核边长（正整数）,步长（正整数）,填充（非负整数）,输出填充（非负整数）', '16,4,2,1,0',
    (s, k, st, p, op) => {
      pi(s, '输入边长'); pi(k, '卷积核边长'); pi(st, '步长'); ni(p, '填充'); ni(op, '输出填充');
      var o = (s - 1) * st - 2 * p + k + op;
      if (o <= 0) fail('输出尺寸不为正，请检查步长、填充与卷积核');
      return out(o, '输出边长') + ' px';
    });

  /* ---------- 参数量与注意力 ---------- */
  calc('train-dw-params', 'ml', '深度可分离卷积参数量', '个，不含偏置（depthwise + pointwise 1×1） · 输入通道（正整数）,输出通道（正整数）,卷积核边长（正整数）', '64,128,3',
    (ci, co, k) => {
      pi(ci, '输入通道'); pi(co, '输出通道'); pi(k, '卷积核边长');
      return out(ci * (k * k + co), '参数量') + ' 个';
    });

  calc('train-embed-params', 'ml', '词嵌入层参数量', '个，不含位置编码 · 词表大小（正整数）,嵌入维度（正整数）', '32000,4096',
    (v, d) => {
      pi(v, '词表大小'); pi(d, '嵌入维度');
      return out(v * d, '参数量') + ' 个';
    });

  calc('train-attn-elems', 'ml', '注意力分数元素数', '个，B×H×S×S · 批大小（正整数）,注意力头数（正整数）,序列长度（正整数）', '8,16,1024',
    (b, h, s) => {
      pi(b, '批大小'); pi(h, '注意力头数'); pi(s, '序列长度');
      return out(b * h * s * s, '元素数') + ' 个';
    });

  calc('train-attn-flops', 'ml', '自注意力矩阵运算量', '次 FLOPs，含 QKᵀ 与 AV，乘加计 2 · 批大小（正整数）,注意力头数（正整数）,序列长度（正整数）,每头维度（正整数）', '8,16,1024,64',
    (b, h, s, d) => {
      pi(b, '批大小'); pi(h, '注意力头数'); pi(s, '序列长度'); pi(d, '每头维度');
      return out(4 * b * h * s * s * d, '运算量') + ' FLOPs';
    });

  calc('train-kv-cache', 'ml', 'KV Cache 显存', 'MiB，1 MiB=1048576 B · 层数（正整数）,KV 头数（正整数）,序列长度（正整数）,每头维度（正整数）,每元素字节数（正整数，FP16=2）', '32,8,4096,128,2',
    (l, h, s, d, b) => {
      pi(l, '层数'); pi(h, 'KV 头数'); pi(s, '序列长度'); pi(d, '每头维度'); pi(b, '每元素字节数');
      return fmt(2 * l * h * s * d * b / 1048576) + ' MiB';
    });

  /* ---------- 批次与步数 ---------- */
  calc('train-batches', 'ml', '每轮批次数', '个，向上取整 · 样本数（非负整数）,批大小（正整数）', '1000,32',
    (n, b) => {
      ni(n, '样本数'); pi(b, '批大小');
      return Math.ceil(n / b) + ' 个';
    });

  calc('train-steps', 'ml', '训练总步数', '步，向上取整后乘轮数 · 样本数（非负整数）,批大小（正整数）,训练轮数（非负整数）', '1000,32,10',
    (n, b, e) => {
      ni(n, '样本数'); pi(b, '批大小'); ni(e, '训练轮数');
      return out(Math.ceil(n / b) * e, '训练总步数') + ' 步';
    });

  /* ---------- 学习率调度 ---------- */
  calc('train-lr-step', 'ml', '阶梯衰减学习率', '无量纲，lr=base×gamma^floor(epoch/step_size) · 初始学习率（>0）,衰减系数（>0，如 0.5）,轮次（非负整数）,衰减周期（正整数）', '0.001,0.5,10,5',
    (base, gamma, epoch, size) => {
      pos(base, '初始学习率'); pos(gamma, '衰减系数'); ni(epoch, '轮次'); pi(size, '衰减周期');
      return fmt(base * Math.pow(gamma, Math.floor(epoch / size))) + '';
    });

  calc('train-lr-cosine', 'ml', '余弦退火学习率', '无量纲，lr=min+0.5×(base−min)×(1+cos(π×step/total)) · 初始学习率（>0）,最小学习率（≥0 且≤初始）,总步数（正整数）,当前步（0 到总步数的整数）', '0.001,0.0001,100,50',
    (base, min, total, step) => {
      pos(base, '初始学习率'); nneg(min, '最小学习率'); pi(total, '总步数'); ni(step, '当前步');
      if (min > base) fail('最小学习率不能大于初始学习率');
      if (step > total) fail('当前步不能超过总步数');
      return fmt(min + 0.5 * (base - min) * (1 + Math.cos(Math.PI * step / total))) + '';
    });

  calc('train-lr-warmup', 'ml', '线性预热学习率', '无量纲，lr=base×min(step,warmup)/warmup · 峰值学习率（>0）,预热步数（正整数）,当前步（非负整数）', '0.001,1000,250',
    (base, warm, step) => {
      pos(base, '峰值学习率'); pi(warm, '预热步数'); ni(step, '当前步');
      return fmt(base * Math.min(step, warm) / warm) + '';
    });

  calc('train-lr-scale', 'ml', '批次线性缩放学习率', '无量纲，lr=base×new_batch/base_batch · 基础学习率（>0）,基础批大小（正整数）,新批大小（正整数）', '0.0005,256,1024',
    (base, b0, b1) => {
      pos(base, '基础学习率'); pi(b0, '基础批大小'); pi(b1, '新批大小');
      return fmt(base * b1 / b0) + '';
    });

  /* ---------- 显存、吞吐与算力 ---------- */
  calc('train-grad-accum', 'ml', '梯度累积等效批大小', '样本数，micro×accum×world · 微批大小（正整数）,累积步数（正整数）,数据并行卡数（正整数）', '4,8,2',
    (m, a, w) => {
      pi(m, '微批大小'); pi(a, '累积步数'); pi(w, '数据并行卡数');
      return out(m * a * w, '等效批大小') + ' 样本';
    });

  calc('train-adam-mem', 'ml', 'Adam 混合精度训练状态显存', 'MiB，每参数占 2×权重字节+12 B（FP32 主权重、一阶与二阶矩），不含激活 · 参数量（正整数，个）,权重与梯度字节数（正整数，FP16=2）', '7000000000,2',
    (p, b) => {
      pi(p, '参数量'); pi(b, '权重与梯度字节数');
      return fmt(p * (2 * b + 12) / 1048576) + ' MiB';
    });

  calc('train-act-mem', 'ml', '激活显存估算', 'MiB，B×S×H×L×bytes（粗估，未计注意力矩阵） · 批大小（正整数）,序列长度（正整数）,隐藏维度（正整数）,层数（正整数）,每元素字节数（正整数，FP16=2）', '8,2048,4096,32,2',
    (b, s, h, l, bytes) => {
      pi(b, '批大小'); pi(s, '序列长度'); pi(h, '隐藏维度'); pi(l, '层数'); pi(bytes, '每元素字节数');
      return fmt(b * s * h * l * bytes / 1048576) + ' MiB';
    });

  calc('train-throughput', 'ml', '训练 Token 吞吐', 'token/s，batch×seq×1000/耗时 · 批大小（正整数）,序列长度（正整数）,单步耗时（毫秒，>0）', '32,2048,100',
    (b, s, ms) => {
      pi(b, '批大小'); pi(s, '序列长度'); pos(ms, '单步耗时');
      return fmt(b * s * 1000 / ms) + ' token/s';
    });

  calc('train-mfu', 'ml', '算力利用率 MFU', '% ，flops/(time×peak×10¹²)×100 · 实际运算量（FLOPs，≥0）,耗时（秒，>0）,峰值算力（TFLOP/s，>0）', '42000000000000000000000,42000000,1000',
    (flops, sec, peak) => {
      nneg(flops, '实际运算量'); pos(sec, '耗时'); pos(peak, '峰值算力');
      var r = flops / (sec * peak * 1e12) * 100;
      if (!Number.isFinite(r)) fail('算力利用率超出可计算范围');
      return fmt(r) + ' %';
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
