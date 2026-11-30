import { useState, useEffect } from "react";
import {
  Field,
  Label,
  Input,
  Description,
  Fieldset,
  Legend,
} from "@headlessui/react";
import { Save, Eye, EyeOff, Sun, Moon, Monitor, PlugZap, Loader2 } from "lucide-react";
import { testOssConnection } from "../lib/tauri";
import type { OssConfig, WatermarkConfig, CompressConfig, DecodeConfig } from "../lib/tauri";
import type { ThemeMode } from "../hooks/useDarkMode";
import { useToast } from "../lib/toastContext";

interface Props {
  ossConfig: OssConfig | null;
  onSaveOss: (oss: OssConfig) => Promise<void>;
  watermarkConfig: WatermarkConfig | null;
  onSaveWatermark: (wm: WatermarkConfig) => Promise<void>;
  compressConfig: CompressConfig | null;
  onSaveCompress: (c: CompressConfig) => Promise<void>;
  decodeConfig: DecodeConfig | null;
  onSaveDecode: (d: DecodeConfig) => Promise<void>;
  themeMode: ThemeMode;
  onSetTheme: (m: ThemeMode) => void;
}

const DEFAULT_RENAME_TEMPLATE = "{date}-{name}-watermarked-{n}";
const DEFAULT_IMM_PROJECT = "watermark-add";
const DEFAULT_NOTIFY_TOPIC = "cloudmark-decode";

export default function SettingsPanel({ ossConfig, onSaveOss, watermarkConfig, onSaveWatermark, compressConfig, onSaveCompress, decodeConfig, onSaveDecode, themeMode, onSetTheme }: Props) {
  const toast = useToast();
  const [oss, setOss] = useState<OssConfig>({
    access_key_id: "",
    access_key_secret: "",
    endpoint: "",
    bucket: "",
    region: "",
    path_prefix: "",
    custom_domain: null,
  });

  const [wm, setWm] = useState<WatermarkConfig>({
    content: "",
    strength: "low",
    quality: 90,
    rename_template_enabled: false,
    rename_template: DEFAULT_RENAME_TEMPLATE,
    auto_delete_source: true,
  });

  const [comp, setComp] = useState<CompressConfig>({ auto_save: false });
  const [dec, setDec] = useState<DecodeConfig>({
    auto_delete: true,
    imm_project: DEFAULT_IMM_PROJECT,
    notify_topic: DEFAULT_NOTIFY_TOPIC,
  });

  useEffect(() => {
    if (watermarkConfig) {
      setWm({
        ...watermarkConfig,
        rename_template_enabled: watermarkConfig.rename_template_enabled ?? false,
        rename_template: watermarkConfig.rename_template || DEFAULT_RENAME_TEMPLATE,
        auto_delete_source: watermarkConfig.auto_delete_source ?? true,
      });
    }
  }, [watermarkConfig]);

  useEffect(() => {
    if (compressConfig) setComp(compressConfig);
  }, [compressConfig]);

  useEffect(() => {
    if (decodeConfig) {
      setDec({
        auto_delete: decodeConfig.auto_delete ?? true,
        imm_project: decodeConfig.imm_project || DEFAULT_IMM_PROJECT,
        notify_topic: decodeConfig.notify_topic || DEFAULT_NOTIFY_TOPIC,
      });
    }
  }, [decodeConfig]);

  const [showSecret, setShowSecret] = useState(false);
  const [savingSection, setSavingSection] = useState<
    "oss" | "watermark" | "compress" | "decode" | null
  >(null);
  const [testingOss, setTestingOss] = useState(false);

  useEffect(() => {
    if (ossConfig) setOss(ossConfig);
  }, [ossConfig]);

  const normalizedOssPayload = (): OssConfig => ({
    ...oss,
    access_key_id: oss.access_key_id.trim(),
    access_key_secret: oss.access_key_secret.trim(),
    endpoint: oss.endpoint.trim(),
    bucket: oss.bucket.trim(),
    region: oss.region.trim(),
    path_prefix: oss.path_prefix?.trim() || null,
    custom_domain: oss.custom_domain?.trim() || null,
  });

  async function handleTestOss() {
    setTestingOss(true);
    try {
      const msg = await testOssConnection(normalizedOssPayload());
      toast.success(msg);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setTestingOss(false);
    }
  }

  async function handleSaveOss() {
    setSavingSection("oss");
    try {
      const payload = normalizedOssPayload();
      await onSaveOss(payload);
      toast.success("OSS 配置已保存");
    } catch (e) {
      toast.error(`保存失败: ${e}`);
    } finally {
      setSavingSection(null);
    }
  }

  const inputClass =
    "mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100";

  return (
    <div className="flex flex-col gap-4 pb-8">

      <Fieldset className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700/60 dark:bg-zinc-900">
        <Legend className="px-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          阿里云 OSS 连接
        </Legend>

        <div className="mt-4 grid grid-cols-2 gap-4">
          <Field className="col-span-2 sm:col-span-1">
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Access Key ID
            </Label>
            <Input
              className={inputClass}
              value={oss.access_key_id}
              onChange={(e) =>
                setOss((p) => ({ ...p, access_key_id: e.target.value }))
              }
              placeholder="LTAI5t..."
            />
          </Field>

          <Field className="col-span-2 sm:col-span-1">
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Access Key Secret
            </Label>
            <div className="relative">
              <Input
                type={showSecret ? "text" : "password"}
                className={inputClass + " pr-10"}
                value={oss.access_key_secret}
                onChange={(e) =>
                  setOss((p) => ({
                    ...p,
                    access_key_secret: e.target.value,
                  }))
                }
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
              >
                {showSecret ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Endpoint
            </Label>
            <Input
              className={inputClass}
              value={oss.endpoint}
              onChange={(e) =>
                setOss((p) => ({ ...p, endpoint: e.target.value }))
              }
              placeholder="oss-cn-hangzhou.aliyuncs.com"
            />
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Bucket
            </Label>
            <Input
              className={inputClass}
              value={oss.bucket}
              onChange={(e) =>
                setOss((p) => ({ ...p, bucket: e.target.value }))
              }
              placeholder="my-bucket"
            />
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Region
            </Label>
            <Input
              className={inputClass}
              value={oss.region}
              onChange={(e) =>
                setOss((p) => ({ ...p, region: e.target.value }))
              }
              placeholder="cn-hangzhou"
            />
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              路径前缀
            </Label>
            <Input
              className={inputClass}
              value={oss.path_prefix ?? ""}
              onChange={(e) =>
                setOss((p) => ({ ...p, path_prefix: e.target.value }))
              }
              placeholder="images/"
            />
            <Description className="mt-1 text-xs text-zinc-500">
              可选，上传文件的 OSS 路径前缀
            </Description>
          </Field>

          <Field className="col-span-2">
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              自定义域名
            </Label>
            <Input
              className={inputClass}
              value={oss.custom_domain ?? ""}
              onChange={(e) =>
                setOss((p) => ({ ...p, custom_domain: e.target.value }))
              }
              placeholder="img.example.com"
            />
            <Description className="mt-1 text-xs text-zinc-500">
              可选，在 OSS 控制台绑定的自定义域名，用于生成外链
            </Description>
          </Field>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleTestOss}
            disabled={
              testingOss ||
              savingSection !== null ||
              !oss.access_key_id.trim() ||
              !oss.access_key_secret.trim() ||
              !oss.endpoint.trim() ||
              !oss.bucket.trim() ||
              !oss.region.trim()
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 shadow-xs transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {testingOss ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="h-4 w-4" />
            )}
            {testingOss ? "测试中..." : "测试连接"}
          </button>
          <button
            onClick={handleSaveOss}
            disabled={
              savingSection !== null ||
              !oss.access_key_id.trim() ||
              !oss.access_key_secret.trim() ||
              !oss.endpoint.trim() ||
              !oss.bucket.trim() ||
              !oss.region.trim()
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingSection === "oss" ? "保存中..." : "保存配置"}
          </button>
        </div>
      </Fieldset>

      <Fieldset className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700/60 dark:bg-zinc-900">
        <Legend className="px-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          默认水印设置
        </Legend>

        <div className="mt-4 grid grid-cols-2 gap-4">
          <Field className="col-span-2">
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              水印文本
            </Label>
            <Input
              className={inputClass}
              value={wm.content}
              onChange={(e) => setWm((p) => ({ ...p, content: e.target.value }))}
              placeholder="版权所有CloudMark"
            />
            <Description className="mt-1 text-xs text-zinc-500">
              添加水印时的默认文本内容
            </Description>
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              默认强度
            </Label>
            <select
              value={wm.strength}
              onChange={(e) => setWm((p) => ({ ...p, strength: e.target.value }))}
              className={inputClass}
            >
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </Field>

          <Field>
            <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              JPEG 质量
            </Label>
            <Input
              type="number"
              min={70}
              max={100}
              className={inputClass}
              value={wm.quality ?? 90}
              onChange={(e) => setWm((p) => ({ ...p, quality: Number(e.target.value) || 90 }))}
            />
            <Description className="mt-1 text-xs text-zinc-500">
              70-100，仅影响 JPEG 输出
            </Description>
          </Field>

          <Field className="col-span-2">
            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={wm.rename_template_enabled}
                onChange={(e) =>
                  setWm((p) => ({ ...p, rename_template_enabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
              />
              <div>
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">启用自动重命名模板</span>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">默认关闭。关闭时沿用默认命名：8位 hex + 原文件名</p>
              </div>
            </label>

            <Label className="mt-4 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              文件名模板
            </Label>
            <Input
              className={[inputClass, !wm.rename_template_enabled ? "cursor-not-allowed opacity-60" : ""]
                .filter(Boolean)
                .join(" ")}
              value={wm.rename_template}
              onChange={(e) => setWm((p) => ({ ...p, rename_template: e.target.value }))}
              placeholder={DEFAULT_RENAME_TEMPLATE}
              disabled={!wm.rename_template_enabled}
            />
            <Description className="mt-1 text-xs text-zinc-500">
              支持变量：{`{date}`}, {`{time}`}, {`{datetime}`}, {`{name}`}, {`{n}`}, {`{id}`}. 扩展名会自动保留，示例：{`{date}-{name}-watermarked-{n}`}
            </Description>
          </Field>

          <Field className="col-span-2">
            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={wm.auto_delete_source}
                onChange={(e) =>
                  setWm((p) => ({ ...p, auto_delete_source: e.target.checked }))
                }
                className="h-4 w-4 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
              />
              <div>
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">加水印后自动删除 OSS 原图</span>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">开启后，本地上传的图片在生成盲水印后会自动删除 OSS 上的未加水印原图（从 OSS 文件页发送的对象不受影响）</p>
              </div>
            </label>
          </Field>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            onClick={async () => {
              setSavingSection("watermark");
              try {
                await onSaveWatermark({
                  ...wm,
                  rename_template: wm.rename_template.trim() || DEFAULT_RENAME_TEMPLATE,
                });
                toast.success("水印设置已保存");
              } catch (e) {
                toast.error(`保存失败: ${e}`);
              } finally {
                setSavingSection(null);
              }
            }}
            disabled={savingSection !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingSection === "watermark" ? "保存中..." : "保存水印设置"}
          </button>
        </div>
      </Fieldset>

      <Fieldset className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700/60 dark:bg-zinc-900">
        <Legend className="px-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          图片压缩设置
        </Legend>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={comp.auto_save}
              onChange={(e) => setComp((p) => ({ ...p, auto_save: e.target.checked }))}
              className="h-4 w-4 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
            />
            <div>
              <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">自动保存压缩结果</span>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">关闭时压缩结果仅保存在临时目录，可复制到剪切板或发送到水印页面</p>
            </div>
          </label>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            onClick={async () => {
              setSavingSection("compress");
              try {
                await onSaveCompress(comp);
                toast.success("压缩设置已保存");
              } catch (e) {
                toast.error(`保存失败: ${e}`);
              } finally {
                setSavingSection(null);
              }
            }}
            disabled={savingSection !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingSection === "compress" ? "保存中..." : "保存压缩设置"}
          </button>
        </div>
      </Fieldset>

      <Fieldset className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700/60 dark:bg-zinc-900">
        <Legend className="px-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          外观
        </Legend>

        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-zinc-600 dark:text-zinc-400">主题模式</p>
          <div className="flex gap-2">
            {([
              { value: "system" as ThemeMode, label: "跟随系统", icon: <Monitor className="h-4 w-4" /> },
              { value: "light" as ThemeMode, label: "浅色", icon: <Sun className="h-4 w-4" /> },
              { value: "dark" as ThemeMode, label: "深色", icon: <Moon className="h-4 w-4" /> },
            ]).map((opt) => (
              <button
                key={opt.value}
                onClick={() => onSetTheme(opt.value)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  themeMode === opt.value
                    ? "bg-primary-50 text-primary-700 ring-1 ring-primary-200 dark:bg-primary-900/30 dark:text-primary-400 dark:ring-primary-800"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </Fieldset>

      <Fieldset className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700/60 dark:bg-zinc-900">
        <Legend className="px-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          水印解析设置
        </Legend>

        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={dec.auto_delete}
              onChange={(e) => setDec((p) => ({ ...p, auto_delete: e.target.checked }))}
              className="h-4 w-4 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
            />
            <div>
              <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">解析后自动删除 OSS 文件</span>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">解析完成后自动删除上传到 OSS 的临时文件</p>
            </div>
          </label>

          <div className="grid grid-cols-2 gap-4 pt-1">
            <Field className="col-span-2 sm:col-span-1">
              <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                IMM 项目名称
              </Label>
              <Input
                className={inputClass}
                value={dec.imm_project}
                onChange={(e) => setDec((p) => ({ ...p, imm_project: e.target.value }))}
                placeholder={DEFAULT_IMM_PROJECT}
              />
              <Description className="mt-1 text-xs text-zinc-500">
                查询盲水印异步任务使用的阿里云 IMM Project
              </Description>
            </Field>

            <Field className="col-span-2 sm:col-span-1">
              <Label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                MNS 通知主题
              </Label>
              <Input
                className={inputClass}
                value={dec.notify_topic}
                onChange={(e) => setDec((p) => ({ ...p, notify_topic: e.target.value }))}
                placeholder={DEFAULT_NOTIFY_TOPIC}
              />
              <Description className="mt-1 text-xs text-zinc-500">
                提交异步解码任务时的通知 Topic 名称
              </Description>
            </Field>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            onClick={async () => {
              setSavingSection("decode");
              try {
                await onSaveDecode({
                  ...dec,
                  imm_project: dec.imm_project.trim() || DEFAULT_IMM_PROJECT,
                  notify_topic: dec.notify_topic.trim() || DEFAULT_NOTIFY_TOPIC,
                });
                toast.success("解析设置已保存");
              } catch (e) {
                toast.error(`保存失败: ${e}`);
              } finally {
                setSavingSection(null);
              }
            }}
            disabled={savingSection !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingSection === "decode" ? "保存中..." : "保存解析设置"}
          </button>
        </div>
      </Fieldset>

      <div className="pb-1 pt-2 text-center text-xs text-zinc-400 dark:text-zinc-500">
        designed by shenghuo2
      </div>
    </div>
  );
}
