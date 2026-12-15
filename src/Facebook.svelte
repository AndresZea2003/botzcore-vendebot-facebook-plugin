<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Monitor from '@lucide/svelte/icons/monitor';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Send from '@lucide/svelte/icons/send';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Store from '@lucide/svelte/icons/store';
	import { siFacebook } from 'simple-icons';
	import { tick } from 'svelte';
	import Page from '#navegador-page';
	import { browsing } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
	import ContactPicker from './ContactPicker.svelte';
	import { needsAnswer, needsLogin, needsUpdate } from './facebook.ts';
	import Publications from './Publications.svelte';
	import { relay, type Draft } from './relay.svelte.ts';

	const tabs = [
		{ id: 'replies', label: 'Respuestas', icon: Inbox },
		{ id: 'publications', label: 'Publicaciones', icon: Store },
		{ id: 'settings', label: 'Ajustes', icon: SlidersHorizontal },
		{ id: 'web', label: 'Navegador', icon: Monitor }
	] as const;
	type View = (typeof tabs)[number]['id'];

	const uid = $props.id();
	let selected = $state<View>();
	let tablist = $state<HTMLElement>();
	const connected = $derived(browsing.standing === 'open' && !browsing.stalled && relay.state === 'ready');
	const login = $derived(relay.state === 'login');
	const noticed = $derived(relay.state === 'notice');
	const unsupported = $derived(relay.state === 'unsupported');
	const editable = $derived(relay.loaded && relay.hasTurn);
	const problem = $derived.by(() => {
		if (browsing.standing === 'machineless') return { title: 'Equipo sin conexión', detail: 'Enciende el motor de botzcore en tu equipo.' };
		if (browsing.standing === 'browserless') return { title: 'Instala Chrome o Edge', detail: `Instálalo en ${browsing.machine ?? 'tu equipo'}. Facebook se abrirá automáticamente.` };
		if (browsing.standing === 'wrong') return { title: 'No se pudo abrir el navegador de Facebook', detail: browsing.trouble };
		return undefined;
	});
	const connection = $derived(
		relay.publications.inBrowser ? 'Marketplace está usando el navegador…' : connected ? 'Sesión iniciada' : login ? 'Falta iniciar sesión' : noticed ? 'Hay un aviso por responder' : unsupported ? 'Actualización pendiente' : problem ? 'No disponible' : browsing.stalled ? 'Reconectando…' : !relay.hasTurn && browsing.standing === 'open' ? 'Navegador abierto' : 'Abriendo Facebook…'
	);
	const view = $derived(selected ?? (connected && !problem ? 'replies' : 'web'));
	const botAvailable = $derived(relay.bots.some(({ id }) => id === relay.settings.bot));
	const drafts = $derived(relay.drafts);
	let openedForLogin = false;

	// Solo la pestaña con el turno abre la portada si su programa todavía no ofrece ms.state.
	$effect(() => {
		if (openedForLogin || !unsupported || !relay.hasTurn || browsing.standing !== 'open') return;
		openedForLogin = true;
		void relay.openForLogin();
	});

	async function show(id: View, focus = false) {
		selected = id;
		if (!focus) return;
		await tick();
		tablist?.querySelector<HTMLButtonElement>(`[data-view="${id}"]`)?.focus();
	}

	function tabKeys(event: KeyboardEvent, index: number) {
		const last = tabs.length - 1;
		let next: number;
		switch (event.key) {
			case 'ArrowRight': next = (index + 1) % tabs.length; break;
			case 'ArrowLeft': next = (index + last) % tabs.length; break;
			case 'Home': next = 0; break;
			case 'End': next = last; break;
			default: return;
		}
		event.preventDefault();
		void show(tabs[next].id, true);
	}

	let edited = $state<Record<string, string>>({});
	const textOf = (draft: Draft) => edited[draft.id] ?? draft.reply;
	let sending = $state<string>();

	async function approve(draft: Draft) {
		if (sending) return;
		sending = draft.id;
		try {
			await relay.approve(draft, textOf(draft));
			if (!relay.drafts.some(({ id }) => id === draft.id)) delete edited[draft.id];
		} finally {
			sending = undefined;
		}
	}

	async function discard(draft: Draft) {
		await relay.discard(draft);
		delete edited[draft.id];
	}

	let testing = $state(false);
	let sample = $state('');
	async function tryBot(event: SubmitEvent) {
		event.preventDefault();
		const text = sample.trim();
		if (!text || !botAvailable || !editable || relay.busy) return;
		await relay.tried(text);
		if (!relay.note && sample.trim() === text) sample = '';
	}
</script>

<div class="facebook">
	<header class="heading">
		<h2 class="identity">
			<svg viewBox="0 0 24 24" fill="#{siFacebook.hex}" aria-hidden="true"><path d={siFacebook.path} /></svg>
			Facebook
		</h2>
		<p class="connection" data-tone={connected ? 'ready' : login || noticed || unsupported || problem ? 'warn' : 'neutral'} role="status">
			<span aria-hidden="true"></span>{connection}
		</p>
	</header>

	<div class="tabs" role="tablist" aria-label="Facebook" bind:this={tablist}>
		{#each tabs as tab, index (tab.id)}
			<button
				id={`${uid}-tab-${tab.id}`}
				data-view={tab.id}
				type="button"
				role="tab"
				aria-selected={view === tab.id}
				aria-controls={`${uid}-${tab.id}`}
				tabindex={view === tab.id ? 0 : -1}
				onclick={() => show(tab.id)}
				onkeydown={(event) => tabKeys(event, index)}
			>
				<tab.icon size={16} aria-hidden="true" />
				<span>{tab.label}</span>
				{#if tab.id === 'replies' && drafts.length}<span class="count">{drafts.length}</span>{/if}
			</button>
		{/each}
	</div>

	{#if login || noticed || unsupported}
		<p class="notice" role="status">{login ? needsLogin : noticed ? needsAnswer : needsUpdate}</p>
	{/if}
	{#if relay.turnNote}
		<p class="notice" role="status">{relay.turnNote}</p>
	{/if}
	{#if relay.note && !(unsupported && relay.note === needsUpdate)}
		<p class="notice" role="status">{relay.note}</p>
	{/if}
	{#if relay.publications.returnProblem}
		<p class="notice" role="status">{relay.publications.returnProblem}</p>
	{/if}

	<div class="workspace" class:web-only={view === 'web'}>
		<div class="pane" id={`${uid}-replies`} role="tabpanel" aria-labelledby={`${uid}-tab-replies`} tabindex="0" hidden={view !== 'replies'}>
			<div class="queue-heading">
				<h3>Por aprobar</h3>
				{#if botAvailable}
					<button class="btn btn-ghost test-button" type="button" aria-expanded={testing} aria-controls={`${uid}-test-bot`} onclick={() => (testing = !testing)}>
						Probar el bot <ChevronDown size={16} aria-hidden="true" />
					</button>
				{/if}
			</div>
			{#if !relay.loaded}
				<p class="empty" role="status">Cargando respuestas…</p>
			{:else}
				{#if botAvailable}
					<div class="test" id={`${uid}-test-bot`} hidden={!testing}>
						<form class="form-row" onsubmit={tryBot}>
							<input class="field" type="text" aria-label="Mensaje de prueba" placeholder="Escribe como si fueras un cliente" bind:value={sample} />
							<button class="btn" type="submit" disabled={!editable || relay.busy || !sample.trim()}>{relay.busy ? 'Probando…' : 'Probar'}</button>
						</form>
						<p class="muted">La respuesta aparece aquí y no se envía por Messenger.</p>
						{#if relay.sample}
							<div class="draft">
								<h4>Resultado de prueba</h4>
								<p class="asked">{relay.sample.asked}</p>
								<p class="asked">{relay.sample.reply}</p>
							</div>
						{/if}
					</div>
				{/if}
				{#if drafts.length}
					<ul class="drafts">
						{#each drafts as draft (draft.id)}
							<li class="draft">
								<h4>{draft.chat}</h4>
								{#if draft.asked}<p class="asked">{draft.asked}</p>{/if}
								<textarea class="field reply" rows="3" aria-label="Respuesta para {draft.chat}" value={textOf(draft)} readonly={!editable || sending === draft.id} oninput={(event) => (edited[draft.id] = event.currentTarget.value)}></textarea>
								<div class="actions">
									<button class="btn btn-ghost" type="button" disabled={!editable || sending === draft.id} onclick={() => discard(draft)}>Descartar</button>
									<button class="btn btn-primary" type="button" disabled={!editable || !!sending || !textOf(draft).trim()} onclick={() => approve(draft)}>
										{#if !relay.settings.dry}<Send size={15} aria-hidden="true" />{/if}
										{relay.settings.dry ? 'Probar sin enviar' : sending === draft.id ? 'Enviando…' : 'Enviar'}
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{:else}
					<div class="empty">
						<p>No hay respuestas pendientes.</p>
						{#if !botAvailable}
							<button class="btn btn-ghost" type="button" onclick={() => show('settings', true)}>Elegir bot <ArrowRight size={16} aria-hidden="true" /></button>
						{/if}
					</div>
				{/if}
			{/if}
		</div>

		<div class="pane" id={`${uid}-publications`} role="tabpanel" aria-labelledby={`${uid}-tab-publications`} tabindex="0" hidden={view !== 'publications'}>
			<Publications {editable} visible={view === 'publications'} publications={relay.publications} />
		</div>

		<div class="pane settings-pane" id={`${uid}-settings`} role="tabpanel" aria-labelledby={`${uid}-tab-settings`} tabindex="0" hidden={view !== 'settings'}>
			{#if !relay.loaded}
				<p class="empty" role="status">Cargando ajustes…</p>
			{:else}
				<div class="settings">
					<section class="group">
						<h3>Atención</h3>
						{#if relay.bots.length}
							<label class="select-bot">
								<span>Bot que responde</span>
								<select class="field" disabled={!editable} value={botAvailable ? relay.settings.bot : ''} onchange={(event) => relay.choose({ bot: event.currentTarget.value, ...(event.currentTarget.value ? {} : { on: false }) })}>
									<option value="">Elige un bot</option>
									{#each relay.bots as bot (bot.id)}<option value={bot.id}>{bot.name}</option>{/each}
								</select>
							</label>
						{:else}
							<p class="muted">Crea un bot en Vendebot para elegirlo aquí.</p>
							<a class="btn btn-ghost go-bots" href="/plugin/plus/bots">Ir a Bots <ArrowRight size={16} aria-hidden="true" /></a>
						{/if}
						<label class="option">
							<span>
								<strong id={`${uid}-attend`}>Atender Messenger</strong>
								<small id={`${uid}-attend-help`}>Solo mensajes nuevos de chats individuales sin silenciar.</small>
							</span>
							<input class="toggle" type="checkbox" role="switch" aria-labelledby={`${uid}-attend`} aria-describedby={`${uid}-attend-help`} checked={relay.settings.on} disabled={!editable || !botAvailable} onchange={(event) => relay.choose({ on: event.currentTarget.checked })} />
						</label>
						<label class="option">
							<span>
								<strong id={`${uid}-auto`}>Envío automático</strong>
								<small id={`${uid}-auto-help`}>{relay.settings.auto ? 'El bot envía sus respuestas cuando el modo en seco está apagado.' : 'Tú apruebas cada respuesta.'}</small>
							</span>
							<input class="toggle" type="checkbox" role="switch" aria-labelledby={`${uid}-auto`} aria-describedby={`${uid}-auto-help`} checked={relay.settings.auto} disabled={!editable} onchange={(event) => relay.choose({ auto: event.currentTarget.checked })} />
						</label>
						<label class="option">
							<span>
								<strong id={`${uid}-dry`}>Modo en seco</strong>
								<small id={`${uid}-dry-help`}>Deja las respuestas para revisar sin enviar mensajes desde Vendebot.</small>
							</span>
							<input class="toggle" type="checkbox" role="switch" aria-labelledby={`${uid}-dry`} aria-describedby={`${uid}-dry-help`} checked={relay.settings.dry} disabled={!editable} onchange={(event) => relay.choose({ dry: event.currentTarget.checked })} />
						</label>
						<label class="option">
							<span>
								<strong id={`${uid}-marketplace`}>Este bot vende por Marketplace</strong>
								<small id={`${uid}-marketplace-help`}>Le enseña al bot elegido cómo atender a compradores de Marketplace.</small>
							</span>
							<input class="toggle" type="checkbox" role="switch" aria-labelledby={`${uid}-marketplace`} aria-describedby={`${uid}-marketplace-help`} checked={relay.settings.marketplace} disabled={!editable || !botAvailable} onchange={(event) => relay.choose({ marketplace: event.currentTarget.checked })} />
						</label>
					</section>

					<section class="group">
						<h3>Contactos</h3>
						<p class="muted">Las conversaciones de Marketplace se atenderán desde esta misma bandeja de Messenger.</p>
						<label class="option">
							<span>
								<strong id={`${uid}-test`}>Modo de prueba</strong>
								<small id={`${uid}-test-help`}>{relay.settings.test ? (relay.settings.only.length ? 'Solo atiende a los contactos elegidos.' : 'Elige a quién puede responder.') : 'Atiende a todos los contactos elegibles.'}</small>
							</span>
							<input class="toggle" type="checkbox" role="switch" aria-labelledby={`${uid}-test`} aria-describedby={`${uid}-test-help`} checked={relay.settings.test} disabled={!editable} onchange={(event) => relay.choose({ test: event.currentTarget.checked })} />
						</label>
						{#if relay.settings.test}
							<ContactPicker
								label="Nombre del chat"
								chosen={relay.settings.only}
								available={relay.names}
								disabled={!editable}
								onadd={(name) => relay.choose({ only: [...relay.settings.only, name] })}
								onremove={(name) => relay.choose({ only: relay.settings.only.filter((one) => one !== name) })}
							/>
						{/if}

					</section>
				</div>
			{/if}
		</div>

		<!-- El mismo navegador acompaña los paneles y ocupa todo el ancho en su pestaña. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (solo recibe tabindex cuando es el panel de su pestaña) -->
		<div
			class="screen-pane"
			id={`${uid}-web`}
			role={view === 'web' ? 'tabpanel' : 'region'}
			aria-labelledby={`${uid}-${view === 'web' ? 'tab-web' : 'web-title'}`}
			tabindex={view === 'web' ? 0 : undefined}
		>
			<div class="web-header">
				<h3 id={`${uid}-web-title`}>Facebook</h3>
				{#if relay.publications.returnProblem}
					<button class="btn" type="button" disabled={!editable || relay.publications.busy || relay.publications.inBrowser} onclick={() => relay.publications.returnToMessenger()}>Volver a Messenger</button>
				{/if}
				{#if browsing.standing === 'open'}
					<button class="btn btn-ghost reload" type="button" aria-label="Recargar Facebook" disabled={relay.publications.inBrowser} onclick={() => browsing.nav('reload')}><RotateCw size={16} aria-hidden="true" /> Recargar</button>
				{/if}
			</div>
			{#if problem}
				<div class="web-error">
					<h4>{problem.title}</h4>
					<p class="muted">{problem.detail}</p>
				</div>
			{:else}
				<div class="viewer"><Page bare compact /></div>
			{/if}
		</div>
	</div>
</div>

<style>
	.facebook {
		container-type: inline-size;
		width: min(100%, 88rem);
		margin-inline: auto;
		padding: 1.25rem clamp(1rem, 3vw, 2rem) 2rem;
		overflow-wrap: anywhere;
	}

	.heading,
	.identity,
	.connection {
		display: flex;
		align-items: center;
	}

	.heading {
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.identity {
		gap: 0.625rem;
		font-size: 1.625rem;
		font-weight: 650;
		letter-spacing: -0.025em;
	}

	.identity svg {
		width: 1.375rem;
	}

	.connection {
		gap: 0.5rem;
		color: var(--color-muted);
		font-size: 0.8125rem;
	}

	.connection span {
		flex: none;
		width: 0.4375rem;
		height: 0.4375rem;
		border-radius: 50%;
		background: var(--color-muted);
	}

	.connection[data-tone='ready'] span {
		background: var(--color-good);
	}

	.connection[data-tone='warn'] span {
		background: var(--color-warning);
	}

	.tabs {
		display: flex;
		gap: clamp(0.125rem, 1cqw, 0.75rem);
		border-bottom: 1px solid var(--color-line);
	}

	.tabs button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		min-width: 0;
		min-height: 44px;
		padding: 0.375rem clamp(0.25rem, 1.5cqw, 1rem);
		border-bottom: 2px solid transparent;
		border-radius: var(--round-md) var(--round-md) 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.2;
		cursor: pointer;
	}

	.tabs button[aria-selected='true'] {
		border-color: var(--color-good);
		color: var(--color-ink);
		font-weight: 600;
	}

	.tabs button:hover {
		background: color-mix(in oklab, var(--color-ink) 5%, transparent);
		color: var(--color-ink);
	}

	.tabs button :global(svg) {
		flex: none;
	}

	.count {
		flex: none;
		border-radius: 999px;
		padding: 0.125rem 0.375rem;
		background: color-mix(in oklab, var(--color-ink) 8%, transparent);
		color: var(--color-ink);
		font-size: 0.75rem;
		line-height: 1.3;
		font-variant-numeric: tabular-nums;
	}

	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: 1.5rem;
		padding-top: 1.25rem;
	}

	.settings-pane {
		container-type: inline-size;
	}

	.workspace:not(.web-only) .screen-pane {
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-line);
	}

	.screen-pane {
		width: 100%;
		max-width: max(19.2rem, calc((100dvh - 13rem) * 1.6));
		justify-self: center;
	}

	.queue-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	h3 {
		font-size: 1.0625rem;
		font-weight: 650;
		letter-spacing: -0.012em;
	}

	.muted,
	.notice {
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.notice {
		width: fit-content;
		margin-top: 1rem;
		padding: 0.5rem 0.75rem;
		border-radius: var(--round-md);
		background: color-mix(in oklab, var(--color-warning) 11%, var(--color-card));
		color: var(--color-ink);
	}

	.drafts,
	.empty,
	.settings {
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--paper);
	}

	.drafts,
	.empty {
		margin-top: 0.625rem;
	}

	.empty,
	.draft {
		padding: 1rem;
	}

	.empty {
		color: var(--color-muted);
	}

	.empty .btn {
		margin-top: 0.5rem;
		color: var(--color-ink);
	}

	.draft + .draft {
		border-top: 1px solid var(--color-line);
	}

	.draft h4 {
		font-weight: 600;
	}

	.asked {
		margin-top: 0.25rem;
		color: var(--color-muted);
		white-space: pre-wrap;
	}

	.reply {
		display: block;
		width: 100%;
		height: auto;
		min-height: 4.75rem;
		margin-top: 0.75rem;
		padding: 0.625rem 0.75rem;
		resize: vertical;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.375rem;
		margin-top: 0.625rem;
	}

	:where(.btn, .field, .reload) {
		min-height: 40px;
	}

	:where(.btn, .reload):disabled {
		cursor: default;
		opacity: 0.55;
	}

	:where(button, select, textarea, input, a):focus-visible {
		outline: 2px solid var(--color-ink);
		outline-offset: 2px;
	}

	.test {
		margin-block: 0.375rem 1rem;
	}

	.test-button[aria-expanded='true'] :global(svg) {
		rotate: 180deg;
	}

	.form-row {
		display: flex;
		gap: 0.5rem;
		margin: 0.25rem 0 0.5rem;
	}

	.form-row input {
		flex: 1;
		min-width: 0;
	}

	.settings {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.group {
		min-width: 0;
		padding: clamp(0.875rem, 2.5cqw, 1.5rem);
	}

	.group + .group {
		border-left: 1px solid var(--color-line);
	}

	.group h3 {
		margin-bottom: 0.625rem;
	}

	.select-bot {
		display: grid;
		gap: 0.375rem;
		margin-bottom: 0.5rem;
		font-weight: 500;
	}

	.select-bot select {
		width: 100%;
		min-width: 0;
	}

	.option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		min-height: 48px;
		padding-block: 0.625rem;
		cursor: pointer;
	}

	.option:has(input:disabled) {
		cursor: default;
	}

	.option + .option {
		border-top: 1px solid var(--color-line);
	}

	.option strong {
		font-weight: 550;
	}

	.option small {
		display: block;
		color: var(--color-muted);
		font-size: 0.8125rem;
	}

	.go-bots {
		margin-block: 0.25rem;
	}

	.web-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.75rem;
		min-height: 40px;
		margin-bottom: 0.625rem;
	}

	.web-error h4 {
		margin-bottom: 0.25rem;
		font-weight: 600;
	}

	.reload {
		flex: none;
		margin-left: auto;
	}

	.viewer {
		--under: 0px;
		aspect-ratio: 16 / 10;
	}

	.viewer :global(.browser.compact) {
		padding: 0;
	}

	.web-error {
		max-width: 36rem;
		padding: 1rem;
		border: 1px solid var(--color-line-strong);
		border-radius: var(--radius);
	}

	@media (width >= 64rem) {
		.facebook {
			display: flex;
			flex-direction: column;
			height: 100%;
			padding-block: 0.625rem 0.75rem;
		}

		.heading,
		.tabs {
			flex: none;
		}

		.heading {
			margin-bottom: 0.375rem;
		}

		.identity {
			font-size: 1.375rem;
			line-height: 1.35;
		}

		@container (min-width: 45rem) {
			.workspace {
				flex: 1;
				min-height: 0;
				grid-template-rows: minmax(0, 1fr);
				align-items: stretch;
				padding-top: 0.75rem;
			}

			.workspace:not(.web-only) {
				grid-template-columns: clamp(20rem, 34%, 30rem) minmax(0, 1fr);
			}

			.workspace:not(.web-only) .screen-pane {
				padding-top: 0;
				border-top: 0;
			}

			.pane {
				min-height: 0;
				overflow-y: auto;
				overscroll-behavior-y: contain;
				scrollbar-width: thin;
				padding: 0 0.1875rem 0.375rem;
			}

			.screen-pane {
				display: flex;
				flex-direction: column;
				min-height: 0;
				max-width: none;
			}

			.web-header {
				flex: none;
			}

			.viewer {
				flex: 1;
				min-height: 0;
				aspect-ratio: auto;
			}

			.draft,
			.group {
				padding: 0.75rem;
			}

			.reply {
				height: 4.5rem;
				min-height: 4.5rem;
				margin-top: 0.5rem;
				padding: 0.5rem 0.625rem;
			}

			.actions {
				margin-top: 0.5rem;
			}

			.option {
				min-height: 44px;
				padding-block: 0.5rem;
			}

			.notice {
				max-height: 5rem;
				overflow-y: auto;
				margin-top: 0.5rem;
			}
		}
	}

	@container (max-width: 46rem) {
		.settings {
			grid-template-columns: minmax(0, 1fr);
		}

		.group + .group {
			border-left: 0;
			border-top: 1px solid var(--color-line);
		}
	}

	@container (max-width: 24rem) {
		.tabs button {
			flex: 1;
		}

		.tabs button :global(svg) {
			display: none;
		}
	}

	@media (width < 64rem) {
		.facebook {
			padding-top: 0.5rem;
		}

		.heading {
			margin-bottom: 0.5rem;
		}

		.identity {
			display: none;
		}
	}

	@media (width < 44rem), (pointer: coarse) {
		:where(.btn, .field, .reload) {
			min-height: 44px;
		}

		:where(.reply, .select-bot select, .form-row input) {
			font-size: 16px;
		}
	}
</style>
