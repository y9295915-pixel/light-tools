/* ml.js — 20 个机器学习指标、神经网络与训练资源计算
 * 经典脚本 IIFE；依赖父级全局 calc(id, cat, name, params, example, fn)。
 * 输入由 calc 解析逗号数字并校验个数与有限性，输出由 calc 转字符串；名称注明单位与条件。
 */
(function (root) {
  'use strict';
  if (typeof root.calc !== 'function') throw new Error('缺少全局 calc 函数，无法注册 ml-* 工具');
  var calc = root.calc;

  function fail(message) { throw new Error(message); }
  function count(value, name) {
    if (!Number.isSafeInteger(value) || value < 0) fail(name + ' 必须是非负整数（样本数）');
    return value;
  }
  function posInt(value, name) {
    if (!Number.isSafeInteger(value) || value <= 0) fail(name + ' 必须是正整数');
    return value;
  }
  function positive(value, message) {
    if (!(value > 0)) fail(message);
    return value;
  }
  function safeInt(value, label) {
    if (!Number.isSafeInteger(value)) fail(label + '超出安全整数范围');
    return value;
  }
  function finite(value, label) {
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  /* ---------- 分类指标（基于混淆矩阵计数，结果均为 0–1 比例） ---------- */

  calc('ml-accuracy', 'ml', '准确率', '比例 0–1，N>0 · TP（非负整数）,TN（非负整数）,FP（非负整数）,FN（非负整数）', '40,40,10,10',
    (tp, tn, fp, fn) => {
      count(tp, 'TP'); count(tn, 'TN'); count(fp, 'FP'); count(fn, 'FN');
      var n = tp + tn + fp + fn;
      positive(n, '总样本数 N=TP+TN+FP+FN 必须大于 0');
      return (tp + tn) / n;
    });

  calc('ml-precision', 'ml', '精确率', '比例 0–1，TP+FP>0 · TP（非负整数）,FP（非负整数）', '10,2',
    (tp, fp) => {
      count(tp, 'TP'); count(fp, 'FP');
      return tp / positive(tp + fp, 'TP+FP 必须大于 0，否则精确率无定义');
    });

  calc('ml-recall', 'ml', '召回率', '比例 0–1，TP+FN>0 · TP（非负整数）,FN（非负整数）', '10,3',
    (tp, fn) => {
      count(tp, 'TP'); count(fn, 'FN');
      return tp / positive(tp + fn, 'TP+FN 必须大于 0，否则召回率无定义');
    });

  calc('ml-f1', 'ml', 'F1 / Dice 分数', '比例 0–1，2TP+FP+FN>0 · TP（非负整数）,FP（非负整数）,FN（非负整数）', '10,2,3',
    (tp, fp, fn) => {
      count(tp, 'TP'); count(fp, 'FP'); count(fn, 'FN');
      return 2 * tp / positive(2 * tp + fp + fn, '2TP+FP+FN 必须大于 0，否则 F1 无定义');
    });

  calc('ml-specificity', 'ml', '特异度', '比例 0–1，TN+FP>0 · TN（非负整数）,FP（非负整数）', '20,2',
    (tn, fp) => {
      count(tn, 'TN'); count(fp, 'FP');
      return tn / positive(tn + fp, 'TN+FP 必须大于 0，否则特异度无定义');
    });

  calc('ml-balanced-accuracy', 'ml', '平衡准确率', '比例 0–1，两分母>0 · TP（非负整数）,FN（非负整数）,TN（非负整数）,FP（非负整数）', '10,3,20,2',
    (tp, fn, tn, fp) => {
      count(tp, 'TP'); count(fn, 'FN'); count(tn, 'TN'); count(fp, 'FP');
      var tpr = tp / positive(tp + fn, 'TP+FN 必须大于 0，否则真正率无定义');
      var tnr = tn / positive(tn + fp, 'TN+FP 必须大于 0，否则真负率无定义');
      return (tpr + tnr) / 2;
    });

  calc('ml-mcc', 'ml', '马修斯相关系数 MCC', '-1–1，四格边缘和均>0 · TP（非负整数）,TN（非负整数）,FP（非负整数）,FN（非负整数）', '10,20,2,3',
    (tp, tn, fp, fn) => {
      count(tp, 'TP'); count(tn, 'TN'); count(fp, 'FP'); count(fn, 'FN');
      var d = (tp + fp) * (tp + fn) * (tn + fp) * (tn + fn);
      if (!(d > 0) || !Number.isFinite(d)) fail('MCC 分母无效：需四格边缘和均大于 0 且数值不溢出');
      return finite((tp * tn - fp * fn) / Math.sqrt(d), 'MCC 结果');
    });

  calc('ml-kappa', 'ml', 'Cohen Kappa', '-1–1，N>0 且 pe<1 · TP（非负整数）,TN（非负整数）,FP（非负整数）,FN（非负整数）', '40,40,10,10',
    (tp, tn, fp, fn) => {
      count(tp, 'TP'); count(tn, 'TN'); count(fp, 'FP'); count(fn, 'FN');
      var n = tp + tn + fp + fn;
      positive(n, '总样本数 N 必须大于 0');
      var po = (tp + tn) / n;
      var pe = ((tp + fp) * (tp + fn) + (tn + fp) * (tn + fn)) / (n * n);
      if (!(pe < 1)) fail('Kappa 无定义：所有样本落在同一类别（pe=1）');
      return finite((po - pe) / (1 - pe), 'Kappa 结果');
    });

  calc('ml-iou', 'ml', '交并比 IoU', '比例 0–1，TP+FP+FN>0 · TP（非负整数）,FP（非负整数）,FN（非负整数）', '10,2,3',
    (tp, fp, fn) => {
      count(tp, 'TP'); count(fp, 'FP'); count(fn, 'FN');
      return tp / positive(tp + fp + fn, 'TP+FP+FN 必须大于 0，否则 IoU 无定义');
    });

  calc('ml-brier', 'ml', 'Brier 分数', '单样本 · 二分类真实标签 0 或 1,预测正类概率', '1,0.8', (y,p)=>{
    if (![0,1].includes(y)||p<0||p>1) throw Error('标签须为 0 或 1，概率须在 0 到 1 之间')
    return (p-y)**2
  })

  /* ---------- 损失函数（单位 nat/样本） ---------- */

  calc('ml-bce', 'ml', '二元交叉熵 BCE', 'nat/样本，p∈(0,1) · y（真实标签 0 或 1）,p（预测概率 0<p<1）', '1,0.8',
    (y, p) => {
      if (y !== 0 && y !== 1) fail('真实标签 y 只能为 0 或 1');
      if (!(p > 0 && p < 1)) fail('预测概率 p 必须在 (0,1) 开区间内，不能为 0 或 1');
      return finite(-(y * Math.log(p) + (1 - y) * Math.log(1 - p)), 'BCE 结果');
    });

  calc('ml-softmax-ce', 'ml', 'Softmax 交叉熵', 'nat/样本，二分类 · 正确类 logit z_t（有限数）,其他类 logit z_o（有限数）', '2,1',
    (zt, zo) => {
      var d = zo - zt; // ln(1+e^(zo-zt))，分段避免溢出
      var loss = d > 0 ? d + Math.log1p(Math.exp(-d)) : Math.log1p(Math.exp(d));
      return finite(loss, 'Softmax 交叉熵');
    });

  /* ---------- 神经网络激活（无量纲） ---------- */

  calc('ml-sigmoid', 'ml', 'Sigmoid 激活', '无量纲，0–1 · z（净输入，有限数）', '0',
    z => {
      if (z >= 0) return 1 / (1 + Math.exp(-z));
      var e = Math.exp(z);
      return e / (1 + e);
    });

  calc('ml-tanh', 'ml', 'Tanh 激活', '无量纲，-1–1 · z（净输入，有限数）', '0',
    z => Math.tanh(z));

  calc('ml-relu', 'ml', 'ReLU 激活', '无量纲，≥0 · z（净输入，有限数）', '-2',
    z => (z > 0 ? z : 0));

  /* ---------- 参数量与训练资源 ---------- */

  calc('ml-dense-params', 'ml', '全连接层参数量', '个，含偏置 · 输入维度（正整数）,输出维度（正整数）', '784,10',
    (nin, nout) => {
      posInt(nin, '输入维度'); posInt(nout, '输出维度');
      return safeInt(nin * nout + nout, '全连接层参数量');
    });

  calc('ml-conv-params', 'ml', '卷积层参数量', '个，含偏置 · 输入通道数（正整数）,卷积核边长（正整数）,输出通道数（正整数）', '3,3,16',
    (cin, k, cout) => {
      posInt(cin, '输入通道数'); posInt(k, '卷积核边长'); posInt(cout, '输出通道数');
      return safeInt((cin * k * k + 1) * cout, '卷积层参数量');
    });

  calc('ml-gemm-flops', 'ml', '矩阵乘 FLOPs', '次，乘加计 2 · M（行数，正整数）,N（列数，正整数）,K（内维，正整数）', '2,3,4',
    (m, n, k) => {
      posInt(m, 'M'); posInt(n, 'N'); posInt(k, 'K');
      return safeInt(2 * m * n * k, '矩阵乘 FLOPs');
    });

  calc('ml-train-tokens', 'ml', '训练 Token 总量', 'token，含批次 · 批大小（正整数）,序列长度（正整数）,训练步数（正整数）', '32,1024,100',
    (batch, seq, steps) => {
      posInt(batch, '批大小'); posInt(seq, '序列长度'); posInt(steps, '训练步数');
      return safeInt(batch * seq * steps, '训练 Token 总量');
    });

  calc('ml-weight-memory', 'ml', '权重显存估算', 'MiB，1 MiB=1048576 B · 参数量（正整数）,每参数字节数（B，如 FP16=2）', '1000000000,2',
    (params, bytes) => {
      posInt(params, '参数量');
      positive(bytes, '每参数字节数必须大于 0');
      return finite(params * bytes / 1048576, '权重显存');
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
