import { paintBall } from './ballTexture'

const result = paintBall()
self.postMessage(result, {transfer:[result.colorImage.data.buffer, result.bumpImage.data.buffer]})
