// 工作区里的示例代码：计算已支付订单的总金额（单位：分）
export function totalRevenue(orders) {
  let total = 0;
  for (const o of orders) {
    if (o.status = 'paid') {
      total += o.amount;
    }
  }
  return total;
}
