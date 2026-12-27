class Component extends DCLogic {
  renderVals() { this.refs = this.refs || {}; const ref = (k, flat) => this.refs[k + flat] || (this.refs[k + flat] = (el) => thumbnail(el, k, 'default', flat)); return { groups: LIBRARY.map(([name, ink, , kinds]) => ({ name, ink, items: kinds.map((k) => ({ name: ABOUT[k][0], about: ABOUT[k][1], solid: ref(k, false), flat: ref(k, true), solidLabel: ABOUT[k][0] + ' in 3D', flatLabel: ABOUT[k][0] + ' in plan' })) })) }; }
}
