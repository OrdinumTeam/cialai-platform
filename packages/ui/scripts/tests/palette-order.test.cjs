// SPDX-License-Identifier: Apache-2.0
// Paleta do ⌘K com a busca vazia: as sessões vêm na ordem de urgência dos
// chips, sem sair do meio dos comandos, pela ABA-19 da 0.8.1.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../src/desktop/palette-registry.js');
const loadUrgency = () => import('../../src/terminals/urgency.js');

test('com a busca vazia as sessões seguem a urgência e os comandos ficam no lugar', async () => {
  const { emptyQueryOrder } = await load();
  const { URGENCY_STATES, urgencyRank } = await loadUrgency();
  const command = (id) => ({ id });
  const session = (id, state) => ({ id, urgency: urgencyRank(state) });
  const items = [
    command('nova'),
    session('parada', 'idle'),
    session('pede', 'approval'),
    session('entregou', 'fresh'),
    session('trabalha', 'working'),
    session('erro', 'error'),
    session('roda', 'running'),
    command('reabrir'),
  ];
  assert.deepEqual(emptyQueryOrder(items).map((item) => item.id), ['nova', 'pede', 'erro', 'trabalha', 'roda', 'entregou', 'parada', 'reabrir']);
  assert.equal(URGENCY_STATES[0], 'approval', 'a ordem é a mesma dos chips e do card');
});

test('empate fica na ordem de antes, e lista sem sessão não muda', async () => {
  const { emptyQueryOrder } = await load();
  const items = [{ id: 'a', urgency: 5 }, { id: 'b', urgency: 0 }, { id: 'c', urgency: 5 }, { id: 'd', urgency: 0 }];
  assert.deepEqual(emptyQueryOrder(items).map((item) => item.id), ['b', 'd', 'a', 'c']);
  const plain = [{ id: 'x' }, { id: 'y' }];
  assert.equal(emptyQueryOrder(plain), plain);
  assert.deepEqual(emptyQueryOrder(null), []);
});

test('a lista montada ao abrir não se mexe quando uma sessão muda de estado', async () => {
  const { emptyQueryOrder } = await load();
  const live = { id: 'a', urgency: 5 };
  const frozen = [{ ...live }, { id: 'b', urgency: 2 }];
  const shown = emptyQueryOrder(frozen).map((item) => item.id);
  live.urgency = 0;
  assert.deepEqual(emptyQueryOrder(frozen).map((item) => item.id), shown, 'a paleta guarda os itens de quando abriu');
});
