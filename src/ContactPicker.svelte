<script lang="ts">
	import X from '@lucide/svelte/icons/x';

	let { label, chosen, available, disabled, onadd, onremove }: {
		label: string;
		chosen: string[];
		available: string[];
		disabled: boolean;
		onadd: (name: string) => void;
		onremove: (name: string) => void;
	} = $props();

	const id = $props.id();
	let typed = $state('');
	const name = $derived(typed.trim());
	const offered = $derived(available.filter((chat) => !chosen.includes(chat)));

	function add(event: SubmitEvent) {
		event.preventDefault();
		if (disabled || !name || chosen.includes(name)) return;
		onadd(name);
		typed = '';
	}
</script>

<div class="contact-picker">
	{#if chosen.length}
		<ul>
			{#each chosen as chat (chat)}
				<li>
					<span title={chat}>{chat}</span>
					<button type="button" disabled={disabled} aria-label="Quitar a {chat}" onclick={() => onremove(chat)}><X size={14} aria-hidden="true" /></button>
				</li>
			{/each}
		</ul>
	{/if}
	<form onsubmit={add}>
		<input class="field" type="text" {disabled} list={id} placeholder={label} aria-label={label} bind:value={typed} />
		<datalist {id}>{#each offered as chat (chat)}<option value={chat}></option>{/each}</datalist>
		<button class="btn" type="submit" disabled={disabled || !name || chosen.includes(name)}>Añadir</button>
	</form>
</div>

<style>
	.contact-picker {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
	}

	ul,
	li,
	form {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	ul {
		flex-wrap: wrap;
	}

	li {
		max-width: 100%;
		min-width: 0;
		gap: 0.125rem;
		border-radius: 999px;
		padding-left: 0.625rem;
		background: color-mix(in oklab, var(--color-ink) 7%, transparent);
		font-size: 0.875rem;
	}

	li span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li button {
		display: grid;
		flex: none;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		color: var(--color-muted);
		cursor: pointer;
	}

	li button:hover {
		background: color-mix(in oklab, var(--color-ink) 9%, transparent);
		color: var(--color-ink);
	}

	input {
		flex: 1;
		min-width: 0;
	}

	form :is(input, button) {
		min-height: 40px;
	}

	form button:disabled {
		cursor: default;
		opacity: 0.55;
	}

	:is(input, button):focus-visible {
		outline: 2px solid var(--color-ink);
		outline-offset: 1px;
	}

	@media (width < 44rem), (pointer: coarse) {
		form :is(input, button),
		li button {
			min-height: 44px;
		}

		li button {
			width: 44px;
		}

		input {
			font-size: 16px;
		}
	}
</style>
