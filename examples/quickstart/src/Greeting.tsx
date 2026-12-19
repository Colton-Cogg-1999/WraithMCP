import { useTranslations } from "next-intl";

export function Greeting({ name }: { name: string }) {
  const t = useTranslations();
  return <h1>{t("welcome", { name })}</h1>;
}
