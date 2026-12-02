const multer = require('multer')

module.exports = (upload, fieldName, label) => (req, res, next) => {
  upload.single(fieldName)(req, res, (err) => {
    if (!err) return next()
    if (err.code === 'INVALID_IMAGE_TYPE') {
      return res.status(400).json({ message: err.message })
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: `${label} must be 5 MB or smaller.` })
      }
      return res.status(400).json({ message: `Invalid ${label.toLowerCase()} upload.` })
    }
    return next(err)
  })
}
