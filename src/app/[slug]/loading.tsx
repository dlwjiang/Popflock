import { FlockLoader } from "@/components/FlockLoader";

export default function RoomLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5">
      <FlockLoader size={68} label="Opening flock…" labelZh="正在打开快闪群…" />
    </div>
  );
}
