import { getShopItemsView } from '../../core/shop.js';
import { formatPad } from './HudController.js';

/**
 * Presentation controller for the between-stage Bug Shop modal.
 */
export class ShopModalController {
  constructor({ elements, audio, onBuy }) {
    this.el = elements;
    this.audio = audio;
    this.onBuy = onBuy;
    this.cursorIndex = 0;
    this.actionFocus = 'buy';
  }

  resetSelection() {
    this.cursorIndex = 0;
    this.actionFocus = 'buy';
  }

  moveCursor(delta, itemCount) {
    if (itemCount <= 0) return;
    this.cursorIndex = (this.cursorIndex + delta + itemCount) % itemCount;
    this.actionFocus = 'buy';
  }

  toggleActionFocus() {
    this.actionFocus = this.actionFocus === 'buy' ? 'next' : 'buy';
  }

  getSelectedItem(state) {
    const items = getShopItemsView(state);
    return items[this.cursorIndex] || null;
  }

  render(state) {
    const { shopStageBadge, shopWallet, shopList, shopDesc, btnShopBuy, btnShopNext } = this.el;
    const items = getShopItemsView(state);
    if (this.cursorIndex < 0 || this.cursorIndex >= items.length) {
      this.cursorIndex = 0;
    }

    shopStageBadge.textContent = `BUG SHOP · LVL ${formatPad(state.level, 2)} CLEAR!`;
    shopWallet.textContent = `PTS: ${formatPad(state.walletPoints, 5)}`;

    shopList.innerHTML = '';
    items.forEach((item, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'shop-row';
      if (idx === this.cursorIndex) row.classList.add('selected');
      if (item.isMax) row.classList.add('maxed');
      else if (!item.affordable) row.classList.add('unaffordable');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', idx === this.cursorIndex ? 'true' : 'false');

      const iconEl = document.createElement('span');
      iconEl.className = 'shop-row-icon';
      iconEl.textContent = item.icon;
      const nameEl = document.createElement('span');
      nameEl.className = 'shop-row-name';
      nameEl.textContent = item.name;
      const pipsEl = document.createElement('span');
      pipsEl.className = 'shop-row-pips';
      pipsEl.textContent = item.pipMeter;
      const costEl = document.createElement('span');
      costEl.className = 'shop-row-cost';
      costEl.textContent = item.isMax ? 'MAX' : `${item.cost}`;

      row.append(iconEl, nameEl, pipsEl, costEl);
      row.addEventListener('click', () => {
        this.audio.ensureContext();
        this.cursorIndex = idx;
        this.actionFocus = 'buy';
        this.render(state);
      });
      row.addEventListener('dblclick', () => {
        this.audio.ensureContext();
        this.cursorIndex = idx;
        if (this.onBuy) this.onBuy(item.id);
      });
      shopList.appendChild(row);
    });

    const selected = items[this.cursorIndex];
    if (selected) {
      const statusHint = selected.isMax
        ? 'MAXED'
        : selected.affordable
          ? `COST: ${selected.cost} PTS`
          : `NEED ${selected.cost - state.walletPoints} MORE PTS`;
      shopDesc.innerHTML = `<span>${selected.description}</span><span class="shop-desc-cost">${statusHint}</span>`;
      btnShopBuy.disabled = selected.isMax || !selected.affordable;
    }

    btnShopBuy.classList.toggle('primary', this.actionFocus === 'buy');
    btnShopNext.classList.toggle('primary', this.actionFocus === 'next');
  }
}
