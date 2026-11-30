import { FlockLoader } from "@/components/FlockLoader";

export default function RootLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5">
      <FlockLoader size={68} label="Popflock…" labelZh="正在打开 Popflock…" />
    </div>
  );
}
