import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpCircle, Download, Loader2, RefreshCw } from "lucide-react";
import { commands, type HfModelVersion } from "@/bindings";
import { Button } from "@/components/ui/Button";
import { Select, type SelectOption } from "@/components/ui/Select";
import { Tooltip } from "@/components/ui/Tooltip";
import { formatModelSize } from "@/lib/utils/format";
import { useModelStore } from "@/stores/modelStore";
import { notify } from "@/stores/noticeStore";
import { useModelsLocked } from "@/stores/transcriptionJobsStore";
import { pickModel } from "./modelEntries";

const DEFAULT_HF_REPO = "archivartaunik/small_be_asr";

const versionOptionKey = (v: HfModelVersion) => `${v.id}::${v.revision}`;

export const BeAsrVersionsPanel: React.FC = () => {
  const { t } = useTranslation();
  const models = useModelStore((s) => s.models);
  const currentModel = useModelStore((s) => s.currentModel);
  const downloadingModels = useModelStore((s) => s.downloadingModels);
  const downloadProgress = useModelStore((s) => s.downloadProgress);
  const locked = useModelsLocked();

  const [repoId, setRepoId] = useState(DEFAULT_HF_REPO);
  const [editingRepo, setEditingRepo] = useState(false);
  const [repoInput, setRepoInput] = useState(DEFAULT_HF_REPO);
  const [versions, setVersions] = useState<HfModelVersion[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [preparing, setPreparing] = useState(false);

  const fetchVersions = useCallback(
    async (targetRepo: string, notifyOnError: boolean) => {
      setFetching(true);
      try {
        const result = await commands.listHfTzfVersions(targetRepo);
        if (result.status === "ok") {
          setVersions(result.data);
          setSelectedKey((prev) => {
            if (prev && result.data.some((v) => versionOptionKey(v) === prev)) {
              return prev;
            }
            const first = result.data[0];
            return first ? versionOptionKey(first) : null;
          });
        } else if (notifyOnError) {
          notify({
            title: t("settings.models.beAsrVersions.fetchError"),
            detail: result.error,
          });
        }
      } catch (err) {
        if (notifyOnError) {
          notify({
            title: t("settings.models.beAsrVersions.fetchError"),
            detail: String(err),
          });
        }
      } finally {
        setFetching(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void fetchVersions(repoId, false);
  }, [repoId, fetchVersions]);

  // Keep downloaded status in sync with local store changes (after download/delete).
  const storeDownloadedById = useMemo(
    () => new Map(models.map((m) => [m.id, m.is_downloaded])),
    [models],
  );

  const selectedVersion = useMemo(
    () =>
      versions.find((v) => versionOptionKey(v) === selectedKey) ??
      versions[0] ??
      null,
    [versions, selectedKey],
  );

  const hasUpdate = useMemo(
    () => versions.some((v) => v.is_update_available),
    [versions],
  );

  const options: SelectOption[] = useMemo(
    () =>
      versions.map((v) => {
        const downloaded = storeDownloadedById.get(v.id) ?? v.is_downloaded;
        const sizeLabel = v.size_mb > 0 ? formatModelSize(v.size_mb) : "";
        const statusTag = v.is_update_available
          ? t("settings.models.beAsrVersions.tagUpdate")
          : v.id === currentModel && downloaded
            ? t("settings.models.beAsrVersions.tagActive")
            : downloaded
              ? t("settings.models.beAsrVersions.tagDownloaded")
              : "";
        const parts = [v.label, sizeLabel, statusTag].filter(Boolean);
        return {
          value: versionOptionKey(v),
          label: parts.join(" · "),
        };
      }),
    [versions, storeDownloadedById, currentModel, t],
  );

  const isSelectedDownloaded = selectedVersion
    ? (storeDownloadedById.get(selectedVersion.id) ??
      selectedVersion.is_downloaded)
    : false;
  const isSelectedDownloading = selectedVersion
    ? selectedVersion.id in downloadingModels
    : false;
  const selectedPercent = selectedVersion
    ? Math.round(downloadProgress[selectedVersion.id]?.percentage ?? 0)
    : 0;
  const isSelectedActive =
    !!selectedVersion &&
    selectedVersion.id === currentModel &&
    isSelectedDownloaded &&
    !selectedVersion.is_update_available;

  const handleAction = async () => {
    if (!selectedVersion || preparing || isSelectedDownloading || locked) return;
    const forceUpdate = selectedVersion.is_update_available;
    setPreparing(true);
    try {
      const result = await commands.prepareHfTzfVersion(
        selectedVersion,
        forceUpdate,
      );
      if (result.status !== "ok") {
        notify({
          title: t("settings.models.beAsrVersions.prepareError"),
          detail: result.error,
        });
        return;
      }
      await useModelStore.getState().loadModels();
      pickModel(result.data);
      if (forceUpdate) {
        // Refresh version flags once the update is queued/completed.
        setTimeout(() => {
          void fetchVersions(repoId, false);
        }, 1500);
      }
    } finally {
      setPreparing(false);
    }
  };

  const handleApplyRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoInput.trim();
    if (!trimmed) return;
    setEditingRepo(false);
    if (trimmed === repoId) {
      void fetchVersions(trimmed, true);
    } else {
      setRepoId(trimmed);
    }
  };

  const actionLabel = isSelectedDownloading
    ? t("settings.models.beAsrVersions.downloading", {
        percent: selectedPercent,
      })
    : selectedVersion?.is_update_available
      ? t("settings.models.beAsrVersions.update")
      : isSelectedActive
        ? t("settings.models.beAsrVersions.active")
        : isSelectedDownloaded
          ? t("settings.models.beAsrVersions.use")
          : t("settings.models.beAsrVersions.downloadAndUse");

  return (
    <div className="mx-[12px] mb-[14px] flex-none rounded-lg border border-line bg-wash/50 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-medium text-text">
            {t("settings.models.beAsrVersions.title")}
          </span>
          <span className="truncate text-xs text-ink-3">{repoId}</span>
          {hasUpdate && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-wash px-2 py-0.5 text-xs font-medium text-warning">
              <ArrowUpCircle className="size-3" aria-hidden="true" />
              {t("settings.models.beAsrVersions.updateBadge")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setRepoInput(repoId);
              setEditingRepo((v) => !v);
            }}
            className="cursor-pointer rounded px-1.5 py-0.5 text-xs text-ink-2 hover:bg-wash hover:text-text focus:outline-none focus-visible:ring-1 focus-visible:ring-logo-primary"
          >
            {t("settings.models.beAsrVersions.changeRepo")}
          </button>
          <Tooltip text={t("settings.models.beAsrVersions.refresh")}>
            <button
              type="button"
              onClick={() => void fetchVersions(repoId, true)}
              disabled={fetching}
              aria-label={t("settings.models.beAsrVersions.refresh")}
              className="grid size-[24px] cursor-pointer place-items-center rounded-full text-ink-2 hover:bg-wash hover:text-text disabled:cursor-default focus:outline-none focus-visible:ring-1 focus-visible:ring-logo-primary"
            >
              <RefreshCw
                className={`size-[13px] ${fetching ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </Tooltip>
        </div>
      </div>

      {editingRepo && (
        <form
          onSubmit={handleApplyRepo}
          className="mt-2 flex items-center gap-2"
        >
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder={t("settings.models.beAsrVersions.repoPlaceholder")}
            className="h-[32px] min-w-0 flex-1 rounded-md border border-line-strong bg-background px-2.5 text-xs text-text focus:border-logo-primary focus:outline-none"
          />
          <Button type="submit" variant="secondary" size="sm">
            {t("settings.models.beAsrVersions.loadRepo")}
          </Button>
        </form>
      )}

      {versions.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="min-w-[240px] flex-1">
            <Select
              value={selectedVersion ? versionOptionKey(selectedVersion) : null}
              options={options}
              onChange={(val) => {
                if (val) setSelectedKey(val);
              }}
              isLoading={fetching}
              placeholder={t("settings.models.beAsrVersions.selectPlaceholder")}
            />
          </div>
          <Button
            variant={
              selectedVersion?.is_update_available || !isSelectedDownloaded
                ? "primary"
                : "secondary"
            }
            size="md"
            disabled={
              !selectedVersion ||
              preparing ||
              isSelectedDownloading ||
              isSelectedActive ||
              locked
            }
            onClick={() => void handleAction()}
            className="flex shrink-0 items-center gap-1.5"
          >
            {preparing || isSelectedDownloading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : selectedVersion?.is_update_available ? (
              <ArrowUpCircle className="size-3.5" aria-hidden="true" />
            ) : !isSelectedDownloaded ? (
              <Download className="size-3.5" aria-hidden="true" />
            ) : null}
            {actionLabel}
          </Button>
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-ink-3">
          {fetching
            ? t("settings.models.beAsrVersions.loading")
            : t("settings.models.beAsrVersions.empty")}
        </p>
      )}

      {selectedVersion?.commit_title && (
        <p className="mt-1.5 truncate text-xs text-ink-3">
          {selectedVersion.commit_title}
        </p>
      )}
    </div>
  );
};
