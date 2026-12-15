// Lo que un bot contesta a un cliente, como sale por Facebook. El bot lo escribe de una vez, y ahí dentro van varias
// cosas (Vendebot se lo dice en su guía de venta): mensajes aparte, separados por una línea «---»; fotos, cada una en su
// línea como una imagen de Markdown (por su dirección en la web, o «foto» por la que su catálogo tiene en este equipo con
// el nombre del producto); y líneas para su persona, que empiezan por «@equipo:» y al cliente no le llegan. Aquí se
// parte en lo que se manda, en su orden: como en el plugin WhatsApp (su parts.ts).

/** Algo que se manda: un mensaje de texto, una foto por su dirección, o la foto de un producto, que está en el equipo, por su nombre. */
export type Part = { text: string } | { image: string; alt: string } | { photo: string };

/** Los mensajes que se mandan de una vez, como mucho: lo que pase de ahí es un bot que se ha ido de largo. */
const most = 8;

const photo = /^!\[([^\]\n]*)\]\((https:\/\/[^)\s]+)\)$/;
/** La foto de un producto por su nombre: `![nombre del producto](foto)`. */
const kept = /^!\[([^\]\n]+)\]\(foto\)$/i;
const note = /^@equipo\s*:/i;
const rule = /^\s*-{3,}\s*$/;

/**
 * Un texto como se escribe en Facebook: sin las marcas de Markdown que no pinta (títulos, dobles asteriscos), con un
 * enlace por su nombre y su dirección, y una imagen que no va en su propia línea, por su dirección.
 */
export function messageText(reply: string): string {
	return reply
		.replace(/\r/g, '')
		.split('\n')
		.filter((line) => !note.test(line.trim()))
		.map((line) =>
			line
				.replace(/^\s*-{3,}\s*$/, '')
				.replace(/!\[([^\]\n]*)\]\(([^)\n]*)\)/g, (_, name: string, address: string) => (/^https?:\/\//i.test(address) ? [name, address].filter(Boolean).join(': ') : ''))
				.replace(/\[([^\]\n]+)\]\((https?:[^)\n]+)\)/g, '$1: $2')
				.replace(/^#{1,6}\s+/, '')
				.replace(/\*\*([^*\n]+)\*\*/g, '$1')
		)
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** Lo que se manda de una respuesta, en su orden: cada mensaje y cada foto. Lo de «@equipo:» se queda fuera. */
export function parted(reply: string): Part[] {
	const parts: Part[] = [];
	let lines: string[] = [];
	const closed = () => {
		const text = messageText(lines.join('\n'));
		if (text) parts.push({ text });
		lines = [];
	};
	for (const line of reply.replace(/\r/g, '').split('\n')) {
		if (note.test(line.trim())) continue;
		if (rule.test(line)) {
			closed();
			continue;
		}
		const shot = photo.exec(line.trim());
		if (shot) {
			closed();
			parts.push({ image: shot[2], alt: shot[1].trim() });
			continue;
		}
		const own = kept.exec(line.trim());
		if (own) {
			closed();
			parts.push({ photo: own[1].trim() });
			continue;
		}
		lines.push(line);
	}
	closed();
	return parts.slice(0, most);
}
