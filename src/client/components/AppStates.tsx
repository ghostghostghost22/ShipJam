/**
 * Full-page and in-shell fallback states for App: boot loader, skeleton grid,
 * 404 page, event not-found / load-error notices, and the "project not found"
 * dialog. Presentation only — all navigation is delegated to callbacks.
 */
import { OctagonAlert, RotateCcw } from "lucide-react";
import { Button, EmptyState, SkeletonCard } from "./Ui";

const NOTICE_WRAP = "mx-auto max-w-7xl px-4 py-10 sm:px-6";

export function SkeletonGrid() {
	return (
		<div
			role="status"
			className="mx-auto max-w-7xl px-4 py-5 sm:px-6"
			aria-busy="true"
			aria-label="Loading projects"
		>
			<div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
				{["a", "b", "c", "d", "e", "f"].map((k) => (
					<SkeletonCard key={k} />
				))}
			</div>
		</div>
	);
}

/** Crisp fallback shown while a lazy-loaded page chunk is fetched. */
export function PageSkeleton() {
	return (
		<div
			role="status"
			aria-busy="true"
			aria-label="Loading page"
			className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6 sm:py-8"
		>
			<div className="sj-shimmer h-5 w-28 rounded bg-subtle" />
			<div className="sj-shimmer h-8 w-64 max-w-full rounded bg-subtle" />
			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				{["a", "b", "c", "d"].map((k) => (
					<div key={k} className="sj-shimmer h-16 rounded-lg border border-line bg-surface" />
				))}
			</div>
			<div className="sj-shimmer h-64 rounded-xl border border-line bg-surface" />
			<span className="sr-only">Loading…</span>
		</div>
	);
}

/** Tiny overlay fallback while the lazy Create-event modal chunk loads. */
export function ModalLoading() {
	return (
		<div
			role="status"
			aria-busy="true"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
		>
			<div className="sj-shimmer rounded-xl border border-line bg-surface px-5 py-4 text-sm text-muted shadow-2xl">
				Opening event creator…
			</div>
		</div>
	);
}

export function LoadingScreen({ label }: { label: string }) {
	return (
		<div className="flex min-h-screen items-center justify-center bg-bg px-4 text-sm text-muted">
			{label}
		</div>
	);
}

export function NotFoundPage({ path, onHome }: { path: string; onHome: () => void }) {
	return (
		<div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg px-4 text-center text-ink">
			<p className="font-mono text-xs uppercase tracking-[0.14em] text-faint">404</p>
			<h1 className="font-display text-3xl font-bold tracking-tight">Page not found</h1>
			<p className="max-w-md text-sm text-muted">
				There is nothing at{" "}
				<code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-xs">{path}</code>. Check the
				link or head back to the expo gallery.
			</p>
			<Button variant="primary" onClick={onHome}>
				Back to expo gallery
			</Button>
		</div>
	);
}

export function BootErrorNotice({ message }: { message: string }) {
	return (
		<div className="flex min-h-screen items-center justify-center bg-bg px-4">
			<EmptyState
				icon={<OctagonAlert size={20} aria-hidden="true" />}
				title="Something went wrong"
				description={message}
				action={
					<Button variant="secondary" onClick={() => window.location.reload()}>
						Reload
					</Button>
				}
			/>
		</div>
	);
}

export function EventMissingNotice({ slug, onHome }: { slug: string; onHome: () => void }) {
	return (
		<div className={NOTICE_WRAP}>
			<EmptyState
				icon={<OctagonAlert size={20} aria-hidden="true" />}
				title="Event not found"
				description={`No event exists at /e/${slug}. It may have been renamed, or the link is wrong.`}
				action={
					<Button variant="primary" onClick={onHome}>
						Open the expo gallery
					</Button>
				}
			/>
		</div>
	);
}

export function EventLoadErrorNotice({
	message,
	onRetry,
}: {
	message: string;
	onRetry: () => void;
}) {
	return (
		<div className={NOTICE_WRAP}>
			<EmptyState
				icon={<OctagonAlert size={20} aria-hidden="true" />}
				title="Could not load this event"
				description={message}
				action={
					<Button variant="secondary" onClick={onRetry}>
						<RotateCcw size={14} aria-hidden="true" />
						Retry
					</Button>
				}
			/>
		</div>
	);
}

export function ProjectMissingDialog({ onClose }: { onClose: () => void }) {
	return (
		<div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
			<button
				type="button"
				aria-label="Close"
				tabIndex={-1}
				onClick={onClose}
				className="sj-backdrop-in absolute inset-0 cursor-default bg-black/50"
			/>
			<div
				role="dialog"
				aria-modal="true"
				aria-label="Project not found"
				className="sj-rise-in relative w-full max-w-md rounded-t-2xl border border-line bg-bg p-6 shadow-2xl sm:rounded-2xl"
			>
				<EmptyState
					className="border-0 bg-transparent px-0 py-4"
					icon={<OctagonAlert size={20} aria-hidden="true" />}
					title="Project not found"
					description="This project is not part of the active event. It may have been removed, or the link is out of date."
					action={
						<Button variant="secondary" onClick={onClose}>
							Back to the gallery
						</Button>
					}
				/>
			</div>
		</div>
	);
}
