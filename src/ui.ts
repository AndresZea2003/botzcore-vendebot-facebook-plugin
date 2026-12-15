import { siMessenger } from 'simple-icons';
import { mount, unmount } from 'svelte';
import styles from './facebook.css?inline';
import { browsing } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
import { relay } from './relay.svelte.ts';
import Facebook from './Facebook.svelte';
import type { PluginKit, PluginParts } from './kit.ts';
import { outside, pointed } from './outside.ts';
import { prepareProfile } from './facebook.ts';

/** Cada `rem` de la hoja, en el tamaño base de Vendebot (--vb-rem, 14px), y no en el de la página (16px). */
const measured = (css: string) =>
	css.replace(/(@(?:media|container)[^{]*)|(-?(?:\d+\.?\d*|\.\d+))rem\b/g, (_, condition: string | undefined, size: string) => condition ?? `calc(${size} * var(--vb-rem, 14px))`);

let sheet: CSSStyleSheet | undefined;
function sheeted(): CSSStyleSheet {
	if (sheet) return sheet;
	const css = measured(styles);
	// Las propiedades registradas (@property) no valen dentro de una sombra: se registran en la página, una vez.
	const registered = css.match(/@property\s+[^{]+\{[^}]*\}/g) ?? [];
	if (registered.length && !document.getElementById('vendebot-facebook-properties')) {
		const style = document.createElement('style');
		style.id = 'vendebot-facebook-properties';
		style.textContent = registered.join('\n');
		document.head.append(style);
	}
	sheet = new CSSStyleSheet();
	sheet.replaceSync(css);
	return sheet;
}

/** Una tienda (la de Lucide, «store»), en el azul de Facebook: la marca de las conversaciones de Marketplace. */
const marketplaceIcon =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#0866FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/></svg>';

const parts: PluginParts = {
	// El canal del que trae conversaciones, como Vendebot enseña cada una: su nombre, y su marca en su color.
	channel: {
		label: 'Messenger',
		icon: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${siMessenger.hex}"><path d="${siMessenger.path}"/></svg>`,
		// Conversaciones usa el mismo turno y el mismo modo en seco que la página de Messenger.
		send: (_kit, name, text) => relay.deliver(name, text),
		dismiss: (_kit, name) => relay.dropped(name),
		// Las de la carpeta Marketplace se distinguen de las de Messenger: con su nombre, y una tienda en el azul de Facebook.
		kind: (name) => (relay.marketplace(name) ? { label: 'Marketplace', icon: marketplaceIcon } : undefined)
	},
	// Vendebot mantiene la atención y las programaciones aunque su persona vaya a otra sección.
	watch: (kit) => relay.attend(kit),
	page(into: HTMLElement, kit: PluginKit) {
		if (outside(kit)) return pointed(into, kit);
		const host = document.createElement('div');
		host.style.height = '100%';
		const root = host.attachShadow({ mode: 'open' });
		root.adoptedStyleSheets = [sheeted()];
		const target = document.createElement('div');
		target.className = 'navegador';
		target.style.height = '100%';
		root.append(target);
		into.append(host);
		// Mientras su página está a la vista, el navegador se mira; al irse, se deja de mirar. Sigue abierto en su máquina.
		const leaveRelay = relay.attend(kit, true);
		let visible = true;
		let leaveBrowser: (() => void) | undefined;
		const watchBrowser = () => {
			if (visible) leaveBrowser = browsing.watch(kit);
		};
		// Si no se pudo preparar el perfil, el visor muestra el error del Navegador.
		void prepareProfile(kit).then(watchBrowser, watchBrowser);
		const app = mount(Facebook, { target });
		return () => {
			visible = false;
			leaveBrowser?.();
			leaveRelay();
			void unmount(app);
			host.remove();
		};
	}
};

export default parts;
