// Vite compila el visor de Navegador. El chequeo de Messenger solo necesita las opciones con las que lo monta.
declare module '#navegador-page' {
	const Page: import('svelte').Component<{ bare?: boolean; compact?: boolean }>;
	export default Page;
}
