import test from 'node:test';
import assert from 'node:assert/strict';
import { totalRevenue } from './orders.js';

const orders = [
  { id: 1, status: 'paid', amount: 1200 },
  { id: 2, status: 'refunded', amount: 800 },
  { id: 3, status: 'paid', amount: 300 },
  { id: 4, status: 'pending', amount: 500 },
];

test('只统计已支付订单的金额', () => {
  assert.equal(totalRevenue(orders), 1500);
});

test('空列表返回 0', () => {
  assert.equal(totalRevenue([]), 0);
});
