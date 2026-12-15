<script lang="ts">
	import type { ListingFields } from './marketplace.ts';
	import type { Publications } from './publications.svelte.ts';
	import { minHours, minInterval, nextTime, type Listing, type Schedule, type Unit } from './scheduling.ts';

	let { editable, visible, publications }: { editable: boolean; visible: boolean; publications: Publications } = $props();
	let listingId = $state<string>();
	let scheduleId = $state<string>();
	let showListing = $state(false);
	let showSchedule = $state(false);
	let title = $state('');
	let price = $state<number>();
	let description = $state('');
	let category = $state('');
	let condition = $state('');
	let urls = $state('');
	let listing = $state('');
	let every = $state<number>(minHours);
	let unit = $state<Unit>('hours');
	let now = $state(Date.now());
	const plan = $derived(publications.plan);
	const disabled = $derived(!editable || publications.busy || publications.inBrowser);
	const needsReview = $derived(plan.pending.some((one) => one.uncertain));
	const nextAllowed = $derived(plan.lastAttempt ? plan.lastAttempt + minInterval : 0);
	const formatDate = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
	const date = (at: number) => formatDate.format(at);
	const fields = (): ListingFields => ({ title, price: price ?? NaN, description, category, condition, photos: urls.split(/\r?\n/) });

	$effect(() => {
		if (!visible) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	function editListing(one?: Listing) {
		listingId = one?.id;
		title = one?.title ?? '';
		price = one?.price;
		description = one?.description ?? '';
		category = one?.category ?? '';
		condition = one?.condition ?? '';
		urls = one?.photos.join('\n') ?? '';
		showListing = true;
	}

	function editSchedule(one?: Schedule) {
		scheduleId = one?.id;
		listing = one?.listing ?? plan.listings[0]?.id ?? '';
		every = one?.every ?? minHours;
		unit = one?.unit ?? 'hours';
		showSchedule = true;
	}

	async function saveListing(event: SubmitEvent) {
		event.preventDefault();
		if (await publications.saveListing(fields(), listingId)) showListing = false;
	}

	async function saveSchedule(event: SubmitEvent) {
		event.preventDefault();
		if (await publications.saveSchedule(listing, every ?? NaN, unit, scheduleId)) showSchedule = false;
	}

	async function changeApproval(input: HTMLInputElement) {
		await publications.setApproval(input.checked);
		input.checked = publications.plan.approval !== false;
	}
</script>

<div class="publications">
	<h3>Publicaciones programadas</h3>
	<p class="muted">Facebook puede restringir cuentas que repiten la misma publicación muchas veces.</p>
	{#if publications.problem}<p class="notice" role="status">{publications.problem}</p>{/if}
	{#if publications.note}<p class="muted" role="status">{publications.note}</p>{/if}

	{#if !publications.loaded}
		{#if !publications.problem}<p class="muted" role="status">{editable ? 'Cargando publicaciones…' : 'Las publicaciones se abren en la pestaña que tiene el turno de Facebook.'}</p>{/if}
	{:else}
		<label class="option"><input type="checkbox" checked={plan.approval !== false} disabled={disabled} onchange={(event) => changeApproval(event.currentTarget)} /> Pedir mi aprobación antes de publicar</label>
		<p class="muted">{plan.approval !== false ? 'Vendebot prepara cada publicación y espera tu aprobación.' : 'Vendebot publica automáticamente al llegar la hora.'} Mantén Vendebot abierto para ejecutar las programaciones.</p>

		{#if plan.pending.length}
			<section>
				<h4>Por aprobar</h4>
				{#if now < nextAllowed}<p class="muted">Puedes volver a publicar a partir de {date(nextAllowed)}.</p>{/if}
				<ul class="records">
					{#each plan.pending as one (one.id)}
						<li>
							<strong>{one.listing.title}</strong> <span class="muted"> · {one.listing.price.toLocaleString('es')}</span>
							<p class="description">{one.listing.description}</p>
							<p class="muted">{one.listing.category} · {one.listing.condition} · {one.listing.photos.length} fotos</p>
							{#if one.uncertain}<p class="notice">Revisa en Facebook si la publicación salió. Descartarla pausa su programación.</p>{/if}
							<div class="actions">
								<button class="btn btn-ghost" type="button" disabled={disabled} onclick={() => publications.discard(one.id)}>Descartar</button>
								<button class="btn" type="button" disabled={disabled} onclick={() => publications.tryListing(one.listing)}>Probar sin publicar</button>
								<button class="btn btn-primary" type="button" disabled={disabled || needsReview || now < nextAllowed} onclick={() => publications.approve(one.id)}>Aprobar y publicar</button>
							</div>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section>
			<div class="heading">
				<h4>Artículos</h4>
				<button class="btn" type="button" disabled={disabled} onclick={() => editListing()}>Añadir publicación</button>
			</div>
			{#if showListing}
				<form class="editor" onsubmit={saveListing}>
					<h5>{listingId ? 'Editar publicación' : 'Nueva publicación'}</h5>
					<div class="fields">
						<label>Título<input class="field" bind:value={title} maxlength="150" required /></label>
						<label>Precio<input class="field" type="number" min="0" max="999999999999.99" step="0.01" bind:value={price} required /></label>
						<label>Categoría<input class="field" bind:value={category} maxlength="150" required /></label>
						<label>Estado del artículo<input class="field" bind:value={condition} placeholder="Por ejemplo, usado en buen estado" maxlength="150" required /></label>
					</div>
					<label>Descripción<textarea class="field" rows="3" bind:value={description} maxlength="9500" required></textarea></label>
					<label>Fotos (hasta 10, una dirección https:// por línea)<textarea class="field" rows="2" bind:value={urls}></textarea></label>
					<div class="actions">
						<button class="btn btn-ghost" type="button" onclick={() => (showListing = false)}>Cancelar</button>
						<button class="btn" type="button" disabled={disabled} onclick={() => publications.tryListing(fields())}>Probar sin publicar</button>
						<button class="btn btn-primary" type="submit" disabled={disabled}>Guardar publicación</button>
					</div>
				</form>
			{/if}
			{#if plan.listings.length}
				<ul class="records">
					{#each plan.listings as one (one.id)}
						<li>
							<strong>{one.title}</strong> <span class="muted"> · {one.price.toLocaleString('es')}</span>
							<p class="description">{one.description}</p>
							<p class="muted">{one.category} · {one.condition} · {one.photos.length} fotos</p>
							{#if one.photos.length}
								<details><summary>Direcciones de las fotos</summary><ul>{#each one.photos as photo (photo)}<li class="photo-address">{photo}</li>{/each}</ul></details>
							{/if}
							<div class="actions">
								<button class="btn btn-ghost" type="button" disabled={disabled} onclick={() => publications.removeListing(one.id)}>Quitar</button>
								<button class="btn" type="button" disabled={disabled} onclick={() => editListing(one)}>Editar</button>
								<button class="btn" type="button" disabled={disabled} onclick={() => publications.tryListing(one)}>Probar sin publicar</button>
							</div>
						</li>
					{/each}
				</ul>
			{:else if !showListing}
				<p class="muted">Añade el primer artículo que quieras publicar.</p>
			{/if}
		</section>

		<section>
			<div class="heading">
				<h4>Programaciones</h4>
				<button class="btn" type="button" disabled={disabled || !plan.listings.length} onclick={() => editSchedule()}>Añadir programación</button>
			</div>
			<p class="muted">Deben pasar al menos {minHours} horas entre publicaciones.</p>
			{#if showSchedule}
				<form class="editor" onsubmit={saveSchedule}>
					<h5>{scheduleId ? 'Editar programación' : 'Nueva programación'}</h5>
					<label>Artículo
						<select class="field" bind:value={listing} required>
							{#each plan.listings as one (one.id)}<option value={one.id}>{one.title}</option>{/each}
						</select>
					</label>
					<div class="fields">
						<label>Publicar cada<input class="field" type="number" bind:value={every} min={unit === 'hours' ? minHours : 1} max={unit === 'hours' ? 87600 : 3650} required /></label>
						<label>Unidad<select class="field" bind:value={unit}><option value="hours">Horas</option><option value="days">Días</option></select></label>
					</div>
					<div class="actions">
						<button class="btn btn-ghost" type="button" onclick={() => (showSchedule = false)}>Cancelar</button>
						<button class="btn btn-primary" type="submit" disabled={disabled}>Guardar programación</button>
					</div>
				</form>
			{/if}
			{#if plan.schedules.length}
				<ul class="records">
					{#each plan.schedules as one (one.id)}
						{@const pending = plan.pending.find(({ schedule }) => schedule === one.id)}
						<li>
							<strong>{plan.listings.find(({ id }) => id === one.listing)?.title ?? 'Artículo quitado'}</strong>
							<p class="muted">Cada {one.every} {one.unit === 'hours' ? 'horas' : one.every === 1 ? 'día' : 'días'} · {one.active ? 'Activa' : 'Pausada'}</p>
							{#if one.active}
								<p class="muted">Próxima vez: {date(nextTime(one, plan))}{pending ? ' (tras resolver la publicación pendiente)' : ''}</p>
							{/if}
							<div class="actions">
								<button class="btn btn-ghost" type="button" disabled={disabled} onclick={() => publications.removeSchedule(one.id)}>Quitar</button>
								<button class="btn" type="button" disabled={disabled} onclick={() => editSchedule(one)}>Editar</button>
								<button class="btn" type="button" disabled={disabled} onclick={() => publications.toggleSchedule(one.id, !one.active)}>{one.active ? 'Pausar' : 'Reanudar'}</button>
							</div>
						</li>
					{/each}
				</ul>
			{:else if !showSchedule}
				<p class="muted">Elige un artículo y con qué frecuencia quieres publicarlo.</p>
			{/if}
		</section>
	{/if}
</div>

<style>
	.publications { max-width: 56rem; }
	h3 { font-size: 1.125rem; font-weight: 650; }
	h4 { font-size: 1rem; font-weight: 650; }
	h5, strong { font-weight: 650; }
	.muted, .notice { font-size: 0.875rem; margin-block: 0.25rem; }
	.muted { color: var(--color-muted); }
	.notice { padding: 0.5rem 0.75rem; border-radius: var(--round-md); background: color-mix(in oklab, var(--color-warning) 11%, var(--color-card)); color: var(--color-ink); }
	section { margin-top: 1.25rem; padding-top: 0.75rem; border-top: 1px solid var(--color-line); }
	.heading, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
	.heading { justify-content: space-between; }
	.actions { justify-content: flex-end; margin-top: 0.375rem; }
	.records, .editor { margin-top: 0.625rem; border-radius: var(--radius); background: var(--surface); box-shadow: var(--paper); }
	.records > li, .editor { padding: 0.875rem; }
	.records > li + li { border-top: 1px solid var(--color-line); }
	.description { max-width: 70ch; white-space: pre-wrap; margin-top: 0.25rem; }
	details { margin-top: 0.375rem; font-size: 0.875rem; }
	summary { cursor: pointer; padding-block: 0.25rem; }
	.photo-address { padding-inline-start: 0.5rem; color: var(--color-muted); }
	.editor, .editor label, .fields { display: grid; gap: 0.5rem; }
	.fields { grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); }
	.editor label { gap: 0.25rem; }
	.field { width: 100%; min-height: 40px; }
	textarea.field { height: auto; padding-block: 0.5rem; resize: vertical; }
	.option { display: flex; align-items: center; gap: 0.625rem; min-height: 40px; margin-top: 0.5rem; cursor: pointer; }
	.option input { accent-color: var(--color-good); width: 1.125rem; height: 1.125rem; flex: none; }
	.btn { min-height: 40px; }
	button:disabled { cursor: default; opacity: 0.55; }
	:where(button, input, select, textarea, summary):focus-visible { outline: 2px solid var(--color-ink); outline-offset: 2px; }
	@media (width < 44rem), (pointer: coarse) {
		.btn, .field, .option { min-height: 44px; }
		.field { font-size: 16px; }
	}
</style>
