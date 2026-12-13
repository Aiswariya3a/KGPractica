import { useState } from "react";
import { assetUrl, resolveCoursePath } from "../../content/assetUrl";
import { useLessonContext } from "../context";
import { Unsupported } from "./Unsupported";

export function LessonImage({ src, alt }: { src: string; alt: string }) {
  const { contentId } = useLessonContext();
  const [failed, setFailed] = useState(false);
  const path = /^[a-z][a-z0-9+.-]*:/i.test(src) ? null : resolveCoursePath(src);
  if (!path) return <Unsupported what="An image from outside the course" detail={alt} />;
  if (failed) {
    return (
      <div className="unsupported" role="img" aria-label={alt}>
        <span aria-hidden="true">⚠ </span>The image could not be loaded. Description: {alt}
      </div>
    );
  }
  return (
    <figure className="lesson-figure">
      <img
        src={assetUrl(contentId, path)}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </figure>
  );
}
