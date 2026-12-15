import type { PluginKit } from './kit.ts';

const advice = [
	'Para ventas por Marketplace, responde con frases cortas y claras.',
	'Al atender a un comprador de Marketplace, confirma disponibilidad y precio solo con datos del negocio. Si no tienes el dato, di que hace falta confirmarlo.',
	'En Marketplace, pregunta la ciudad o el barrio si todavía no lo sabes y hace falta para acordar entrega o recogida.',
	'En Marketplace, propón un paso concreto para cerrar la venta, sin presionar ni inventar información.'
];

type Bots = PluginKit['vendebot']['bots'];

export async function teachSales(bots: Bots, bot: string, enabled: boolean) {
	const known = bots.taught(bot);
	const lines = enabled ? advice : [];
	if (known.length !== lines.length || lines.some((line, i) => line !== known[i])) await bots.teach(bot, lines);
}

export async function withSalesAdvice<T>(bots: Bots, bot: string, enabled: boolean, marketplace: boolean, work: () => Promise<T>): Promise<T> {
	if (enabled || !marketplace) {
		await teachSales(bots, bot, enabled);
		return work();
	}
	// Vendebot guarda las reglas por bot. Para un chat identificado, se retiran después de su respuesta.
	try {
		await teachSales(bots, bot, true);
		return await work();
	} finally {
		await teachSales(bots, bot, false);
	}
}
