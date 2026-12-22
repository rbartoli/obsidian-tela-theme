// Obsidian 1.16 draws date properties itself: typed segments on desktop, and on
// mobile a label over an invisible native input. Neither has an icon in the
// field, so check that all four are there and their text fits inside.
const ownFields = `[...document.querySelectorAll('.metadata-property .date-input')].map((field) => {
	const text = field.querySelector('.date-input-segments, .date-input-display')
	const f = field.getBoundingClientRect()
	const t = text?.getBoundingClientRect()
	return { name: field.closest('.metadata-property').dataset.propertyKey, fits: !!t && t.width > 0 && t.left >= f.left - 1 && t.right <= f.right + 1 && t.top >= f.top - 1 && t.bottom <= f.bottom + 1 }
})`

// Before 1.16 they are Chromium's native controls, inspected through CDP: their
// icon and text live in a user-agent shadow root, which document.querySelector
// cannot reach.
export async function assertDateInputSeparation(page) {
	const own = await page.evaluate(ownFields)
	if (own.length) {
		if (own.length !== 4) throw new Error(`expected four date fields, found ${own.length}`)
		const bad = own.filter((f) => !f.fits).map((f) => f.name)
		if (bad.length) throw new Error(`date text missing or outside its field: ${bad.join(', ')}`)
		return
	}
	const { root } = await page.send('DOM.getDocument', { depth: -1, pierce: true })
	const attrs = (node) => Object.fromEntries(Array.from({ length: (node.attributes?.length ?? 0) / 2 }, (_, i) => node.attributes.slice(i * 2, i * 2 + 2)))
	function* descendants(node) {
		yield node
		for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) yield* descendants(child)
	}
	const inputs = [...descendants(root)].filter((n) => n.nodeName === 'INPUT' && ['date', 'datetime-local'].includes(attrs(n).type) && attrs(n).disabled === undefined)
	if (inputs.length !== 4) throw new Error(`expected four date inputs, found ${inputs.length}`)
	const bounds = async (node) => {
		const { model } = await page.send('DOM.getBoxModel', { nodeId: node.nodeId })
		const q = model.border
		return { left: Math.min(q[0], q[2], q[4], q[6]), right: Math.max(q[0], q[2], q[4], q[6]), top: Math.min(q[1], q[3], q[5], q[7]), bottom: Math.max(q[1], q[3], q[5], q[7]) }
	}
	for (const input of inputs) {
		const nodes = [...descendants(input)]
		const picker = nodes.find((n) => attrs(n).pseudo === '-webkit-calendar-picker-indicator')
		const fields = nodes.filter((n) => /^-webkit-datetime-edit-.*-field$/.test(attrs(n).pseudo ?? ''))
		if (!picker || !fields.length) throw new Error('native date input icon or text fields missing')
		const icon = await bounds(picker)
		for (const field of fields) {
			const text = await bounds(field)
			if (Math.min(icon.right, text.right) > Math.max(icon.left, text.left) && Math.min(icon.bottom, text.bottom) > Math.max(icon.top, text.top)) {
				throw new Error(`calendar icon overlaps ${attrs(input).type} ${attrs(field)['aria-label']} field`)
			}
		}
	}
}
